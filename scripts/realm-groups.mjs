#!/usr/bin/env node
/**
 * The organisation's groups and the rights they give, created in the `players` realm.
 *
 * A group says who somebody is in the organisation; a realm role is one right; a group gives its members its roles.
 * An account may be in several groups and has the roles of all of them. The applications check the roles, never the
 * groups: who has a right is changed here, not in their code.
 *
 * Names: a team ends in `-team`. The others are not teams: `board` and `management` are responsibilities, held beside
 * a team or not, and `beta-tester` only opens the game app (being in it gives no right to invite anybody in it).
 *
 *   node scripts/realm-groups.mjs --url https://auth.altered.re            # shows what it would do, writes nothing
 *   node scripts/realm-groups.mjs --url https://auth.altered.re --apply    # does it
 *
 * Options: --realm (players), --admin-realm (master), --user (asked), --otp (asks for a one-time code too).
 * The password is asked; KC_ADMIN_PASSWORD or KC_ADMIN_TOKEN in the environment replaces the question.
 *
 * Run again, it only creates what is missing, and renames a group of RENAMED (its members and roles stay). It never deletes nor takes anything away (what the realm has beyond
 * GROUPS is listed, and left), and it puts nobody in a group. Needs Node 18 or later, nothing to install.
 */
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';

const ROLES = {
  'tumult-beta': 'Use the game app (Altered Arena) during its closed beta',
  'tumult-all-replays': 'Open the replay of any archived game in the game app, not only the games one played',
  'ownership-rewards': 'Give rewards in AlteredOwnership, production',
  'ownership-rewards-preprod': 'Give rewards in AlteredOwnership, preprod',
  'cards-edit': 'Edit the card referential (cards, effects, sets, lore, rulings) and publish it',
  'cards-lore': 'Edit the lore of the cards, and nothing else of them',
  'cards-bans': 'Edit the ban lists, the formats and their seasons',
};

const GROUPS = {
  board: ['tumult-beta', 'ownership-rewards', 'ownership-rewards-preprod', 'cards-edit', 'cards-bans'],
  management: [],
  'lore-team': ['cards-lore'],
  'developer-team': ['tumult-beta', 'tumult-all-replays', 'ownership-rewards-preprod', 'cards-edit'],
  'communication-team': [],
  'organized-play-team': ['cards-bans'],
  'beta-tester': ['tumult-beta'],
};

/** The teams' first names, before `-team`: new name -> former one */
const RENAMED = {
  'lore-team': 'lore',
  'developer-team': 'developer',
  'communication-team': 'communication',
  'organized-play-team': 'organized-play',
};

/** The clients whose application reads these roles in the access token, or passes it to an API that does */
const READERS = {
  'altered-reunion-client': ['tumult-beta', 'tumult-all-replays'],
  // The website: its admin shows the pages of the roles, and calls CardApi with the token
  'main-site': ['cards-edit', 'cards-lore', 'cards-bans'],
};

const { values: opt } = parseArgs({
  options: {
    url: { type: 'string' },
    realm: { type: 'string', default: 'players' },
    'admin-realm': { type: 'string', default: 'master' },
    user: { type: 'string' },
    otp: { type: 'boolean', default: false },
    apply: { type: 'boolean', default: false },
  },
});

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    // Hidden: written apart, as nothing of what readline writes shows. Otherwise readline writes it, or it would erase it
    if (hidden) process.stdout.write(question);
    const output = hidden ? new Writable({ write: (_chunk, _encoding, done) => done() }) : process.stdout;
    const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
    rl.question(hidden ? '' : question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function adminToken(base) {
  if (process.env.KC_ADMIN_TOKEN) return process.env.KC_ADMIN_TOKEN;
  const form = {
    grant_type: 'password',
    client_id: 'admin-cli',
    username: opt.user ?? ((await ask(`Username of a Keycloak admin (realm ${opt['admin-realm']}, not your player account): `)).trim()),
    password: process.env.KC_ADMIN_PASSWORD ?? (await ask('Password: ', true)),
  };
  if (opt.otp) form.totp = await ask('One-time code: ');
  const res = await fetch(`${base}/realms/${encodeURIComponent(opt['admin-realm'])}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams(form),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = `sign-in refused (HTTP ${res.status}): ${body.error_description ?? body.error ?? 'no reason given'}`;
    if (body.error !== 'invalid_grant') fail(reason);
    // Keycloak says the same for all of these
    fail(`${reason}
  - the account must be one of the realm "${opt['admin-realm']}", the one that opens ${base}/admin/${opt['admin-realm']}/console/
    (an admin who signs in on another realm's console: --admin-realm <that realm>)
  - it has two-factor authentication: ${opt.otp ? 'the one-time code may have expired, try a new one' : 'run again with --otp'}
  - preprod and production have their own accounts and passwords`);
  }
  return body.access_token;
}

async function main() {
  if (!opt.url) fail('--url is needed, for example --url https://auth.altered.re');
  const base = opt.url.replace(/\/+$/, '');
  const token = await adminToken(base);
  const root = `${base}/admin/realms/${encodeURIComponent(opt.realm)}`;

  async function kc(method, path, body) {
    const res = await fetch(root + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  console.log(`Realm ${opt.realm} on ${base}${opt.apply ? '' : ' (dry run: nothing is written)'}\n`);
  let changes = 0;
  const step = async (what, write) => {
    changes++;
    console.log(`  + ${what}`);
    if (opt.apply) await write();
  };
  const notes = [];

  // `briefRepresentation` leaves out the attributes; `max`: more than the realm will ever have
  const readRoles = async () => new Map((await kc('GET', '/roles?max=1000')).map((r) => [r.name, r]));
  const readGroups = async () => new Map((await kc('GET', '/groups?max=1000&briefRepresentation=true')).map((g) => [g.name, g]));

  console.log('Roles');
  let roles = await readRoles();
  for (const [name, description] of Object.entries(ROLES)) {
    if (roles.has(name)) console.log(`  = ${name}`);
    else await step(name, () => kc('POST', '/roles', { name, description }));
  }
  if (opt.apply) roles = await readRoles();

  console.log('\nGroups');
  let groups = await readGroups();
  for (const name of Object.keys(GROUPS)) {
    const former = groups.get(RENAMED[name]);
    if (groups.has(name)) {
      console.log(`  = ${name}`);
      if (former) notes.push(`Both ${name} and its former name ${former.name} exist: move the members of ${former.name}, then delete it.`);
    } else if (former) {
      await step(`${name} (renamed from ${former.name})`, async () => {
        const full = await kc('GET', `/groups/${former.id}`);
        await kc('PUT', `/groups/${former.id}`, { ...full, name, path: `/${name}` });
      });
    } else await step(name, () => kc('POST', '/groups', { name }));
  }
  if (opt.apply) groups = await readGroups();

  console.log('\nRoles given by the groups');
  for (const [name, wanted] of Object.entries(GROUPS)) {
    // In a dry run, a group still to be renamed is read under its former name
    const group = groups.get(name) ?? groups.get(RENAMED[name]);
    const given = group ? (await kc('GET', `/groups/${group.id}/role-mappings/realm`)).map((r) => r.name) : [];
    for (const role of wanted) {
      if (given.includes(role)) console.log(`  = ${name} -> ${role}`);
      else await step(`${name} -> ${role}`, () => kc('POST', `/groups/${group.id}/role-mappings/realm`, [roles.get(role)]));
    }
    const extra = given.filter((r) => !wanted.includes(r));
    if (extra.length) notes.push(`${name} also gives ${extra.join(', ')}, which this script does not know: left as it is.`);
  }

  // An application only sees a role when its client puts it in the access token
  for (const [clientId, read] of Object.entries(READERS)) {
    const [client] = await kc('GET', `/clients?clientId=${encodeURIComponent(clientId)}`);
    if (!client) {
      notes.push(`The client ${clientId} does not exist in this realm: ${read.join(', ')} cannot reach its application.`);
      continue;
    }
    const scopes = await kc('GET', `/clients/${client.id}/default-client-scopes`);
    const mappers = [...(client.protocolMappers ?? [])];
    for (const s of scopes) mappers.push(...((await kc('GET', `/client-scopes/${s.id}/protocol-mappers/models`)) ?? []));
    const sent = mappers.some(
      (m) =>
        m.protocolMapper === 'oidc-usermodel-realm-role-mapper' &&
        m.config?.['access.token.claim'] === 'true' &&
        m.config?.['claim.name'] === 'realm_access.roles',
    );
    if (!sent) {
      // Optional: sent only to an application that asks for the scope "roles" by name when it signs in, which it does not
      const optional = (await kc('GET', `/clients/${client.id}/optional-client-scopes`)).some((s) => s.name === 'roles');
      notes.push(
        `${clientId} does not send the roles: in Clients > ${clientId} > Client scopes, ` +
          (optional ? 'change the assigned type of "roles" from Optional to Default.' : 'add the client scope "roles" as Default.'),
      );
    }
    if (!client.fullScopeAllowed) {
      const allowed = (await kc('GET', `/clients/${client.id}/scope-mappings/realm/composite`)).map((r) => r.name);
      const missing = read.filter((r) => !allowed.includes(r));
      if (missing.length)
        notes.push(`${clientId} has "Full scope allowed" off and does not let ${missing.join(', ')} through: assign it in Client scopes > ${clientId}-dedicated > Scope.`);
    }
  }

  if (notes.length) console.log(`\nTo check\n${notes.map((n) => `  ! ${n}`).join('\n')}`);
  if (!changes) console.log('\nNothing to change.');
  else if (opt.apply) console.log(`\nDone: ${changes} change(s).`);
  else console.log(`\n${changes} change(s) to make. Run again with --apply to do it.`);
}

// fetch says only "fetch failed" when the server cannot be reached: its cause says why
main().catch((e) => fail(e.cause ? `${opt.url} cannot be reached (${e.cause.code ?? e.cause.message})` : e.message));
