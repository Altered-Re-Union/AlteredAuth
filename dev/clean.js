// Cleanup & idempotent dev-seed enrichment for the Keycloak `players` realm.
// Reads dev/realm-export-raw.json if present; otherwise enriches dev/realm-export.json
// in place so the committed seed always matches the rules below.
// Run: node dev/clean.js
const fs = require("fs");
const path = require("path");

const RAW_INPUT = path.join(__dirname, "realm-export-raw.json");
const OUTPUT = path.join(__dirname, "realm-export.json");
const INPUT = fs.existsSync(RAW_INPUT) ? RAW_INPUT : OUTPUT;

const APP_OPTIONAL_SCOPES = [
  "bga-game-history",
  "read-decks",
  "write-deck",
  "read-collection",
];

// Application clients kept from the prod export, with their redirect URIs / web
// origins / secret overridden to local values for the "altered-dev-environment"
// stack. Traefik HTTPS domains (*.altered.local.gd) are listed alongside the
// direct HTTP fallback ports (Tls:Enabled=false).
const CLIENT_OVERRIDES = {
  // Used by altered-core-decks-api (KEYCLOAK_CLIENT_ID) and the deckbuilder.
  // directAccessGrants enabled so we can mint tokens locally via password grant.
  "toxicity-deckbuilder": {
    rootUrl: "https://decks.altered.local.gd",
    secret: "dev-toxicity-deckbuilder-secret",
    directAccessGrantsEnabled: true,
    redirectUris: [
      "https://decks.altered.local.gd/*",
      "http://decks.altered.local.gd:8001/*",
      "http://localhost:8001/*",
    ],
    webOrigins: ["+"],
    attributes: {
      "post.logout.redirect.uris": "+",
    },
    ensureOptionalClientScopes: ["bga-game-history"],
  },
  // Used by AlteredOwnership (Keycloak__ClientId). Confidential client; the SPA's
  // server-side OIDC code flow runs in the .NET server. The callback path is
  // /api/auth/callback (signout /api/auth/signout-callback) — wildcard covers both.
  "ownership-frontend": {
    secret: "preprod-ownership-frontend-secret",
    redirectUris: [
      "https://ownership.altered.local.gd/*",
      "http://ownership.altered.local.gd:8003/*",
      "http://localhost:8003/*",
    ],
    webOrigins: ["+"],
    attributes: {
      "post.logout.redirect.uris": "+",
    },
    ensureOptionalClientScopes: ["bga-game-history"],
  },
  // Used by alteredcore-website (config.local.php KC_CLIENT_ID). Confidential
  // client; the site runs the auth-code + token exchange server-side. The
  // callback path is /auth/keycloak-callback.php and logout posts back to "/".
  // directAccessGrants is enabled in local dev so docker/stack/seed-decks.php
  // can mint a token for bob to seed community decks.
  // `roles` is a default scope: the site passes its token to CardApi, which reads
  // the cards-* roles in it. `fullScopeAllowed: false` with REALM_SCOPE_MAPPINGS
  // limits the token to these, and avoids Keycloak 26.8's `full-scope-allowed`
  // deprecation warning.
  // `attributes` is merged (not replaced), so only post.logout.redirect.uris is
  // swapped from the prod value to the local one ("+" = reuse the redirect URIs).
  "main-site": {
    rootUrl: "https://website.altered.local.gd",
    adminUrl: "https://website.altered.local.gd",
    baseUrl: "https://website.altered.local.gd",
    secret: "dev-main-site-secret",
    directAccessGrantsEnabled: true,
    fullScopeAllowed: false,
    redirectUris: [
      "https://website.altered.local.gd/*",
      "http://website.altered.local.gd:18181/*",
      "http://localhost:18181/*",
    ],
    webOrigins: ["+"],
    attributes: {
      "post.logout.redirect.uris": "+",
    },
    ensureDefaultClientScopes: ["roles"],
    ensureOptionalClientScopes: ["bga-game-history"],
  },
  // Built-in Keycloak admin clients: ensure `kc-admin-api` is assigned as a
  // default scope so the export matches Keycloak 26.8.4 natively.
  "admin-cli": {
    ensureDefaultClientScopes: ["kc-admin-api"],
  },
  "security-admin-console": {
    ensureDefaultClientScopes: ["kc-admin-api"],
  },
  // Read-only user-search service account (client credentials grant only, no
  // browser flow, so redirectUris/webOrigins from prod are left as-is). Prod
  // export masks the secret, so a fixed dev one is needed to mint tokens locally.
  // Keycloak 26.8.4 (CVE-2026-127227) enforces the `kc-admin-api` audience on
  // Admin REST API calls, and callers use bare `grant_type=client_credentials`
  // without a `scope` parameter, so both `kc-admin-api` and `roles` MUST be
  // default client scopes. `fullScopeAllowed: false` + `realm-management`
  // `view-users` scope mapping eliminates the 26.8 deprecation warning while
  // keeping tokens least-privilege.
  "players-readonly-svc": {
    secret: "dev-players-readonly-svc-secret",
    fullScopeAllowed: false,
    ensureDefaultClientScopes: ["kc-admin-api", "roles"],
  },
};

// Clients ensured present in local dev (upserted if missing from the raw export;
// if already present in a future prod export, their local dev fields are applied
// over the exported record).
const DEV_CLIENTS = {
  // Used by altered-draft (KEYCLOAK_CLIENT_ID). Confidential BFF client with PKCE
  // S256; callback is /auth/callback. Requests `openid profile read-decks write-deck`
  // and reads `pseudo` + `realm_access.roles` (auth.js).
  "altered-draft": {
    clientId: "altered-draft",
    name: "Altered Draft (local dev)",
    enabled: true,
    alwaysDisplayInConsole: false,
    clientAuthenticatorType: "client-secret",
    secret: "dev-altered-draft-secret",
    redirectUris: [
      "https://draft.altered.local.gd/*",
      "http://draft.altered.local.gd:8010/*",
      "http://localhost:8010/*",
      "http://localhost:5173/*",
    ],
    webOrigins: ["+"],
    bearerOnly: false,
    consentRequired: false,
    standardFlowEnabled: true,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: true,
    serviceAccountsEnabled: false,
    publicClient: false,
    frontchannelLogout: true,
    protocol: "openid-connect",
    attributes: {
      "pkce.code.challenge.method": "S256",
      "post.logout.redirect.uris": "+",
    },
    authenticationFlowBindingOverrides: {},
    fullScopeAllowed: true,
    defaultClientScopes: [
      "web-origins",
      "acr",
      "profile",
      "roles",
      "basic",
      "email",
    ],
    optionalClientScopes: [
      "offline_access",
      ...APP_OPTIONAL_SCOPES,
    ],
  },
  // Used by AlteredAccess (Keycloak:ClientId). Matches AlteredAccess/scripts/
  // keycloak-setup.mjs and src/Access/appsettings.json: confidential, PKCE S256,
  // fullScopeAllowed: false with scopeMappings limiting tokens to access-* roles.
  // App callback paths are /connexion/retour and /deconnexion/retour (covered by /*).
  "altered-access-web": {
    clientId: "altered-access-web",
    name: "Altered Access",
    enabled: true,
    alwaysDisplayInConsole: false,
    clientAuthenticatorType: "client-secret",
    secret: "dev-altered-access-web-secret",
    redirectUris: [
      "https://access.altered.local.gd/*",
      "http://access.altered.local.gd:8011/*",
      "http://localhost:8011/*",
    ],
    webOrigins: ["+"],
    bearerOnly: false,
    consentRequired: false,
    standardFlowEnabled: true,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: false,
    serviceAccountsEnabled: false,
    publicClient: false,
    frontchannelLogout: false,
    protocol: "openid-connect",
    attributes: {
      "pkce.code.challenge.method": "S256",
      "post.logout.redirect.uris": "+",
    },
    authenticationFlowBindingOverrides: {},
    fullScopeAllowed: false,
    protocolMappers: [
      {
        name: "realm roles",
        protocol: "openid-connect",
        protocolMapper: "oidc-usermodel-realm-role-mapper",
        consentRequired: false,
        config: {
          "claim.name": "realm_access.roles",
          "jsonType.label": "String",
          multivalued: "true",
          "access.token.claim": "true",
          "id.token.claim": "false",
          "userinfo.token.claim": "false",
        },
      },
      {
        name: "pseudo",
        protocol: "openid-connect",
        protocolMapper: "oidc-usermodel-attribute-mapper",
        consentRequired: false,
        config: {
          "user.attribute": "pseudo",
          "claim.name": "pseudo",
          "jsonType.label": "String",
          "access.token.claim": "false",
          "id.token.claim": "true",
          "userinfo.token.claim": "false",
        },
      },
    ],
    defaultClientScopes: ["basic"],
    optionalClientScopes: [],
  },
  // Used by AlteredAccess (Keycloak:AdminClientId). Service account only.
  // Production enables FGAP v2 (adminPermissionsEnabled: true) via keycloak-setup.mjs
  // so only `view-users` + per-group manage-membership permissions are granted.
  // Because FGAP v2 group resource permissions rely on generated group UUIDs (which
  // stripIds removes) and the dynamic `admin-permissions` client, the static dev
  // seed grants `realm-management` `view-users` + `manage-users` (not `realm-admin`).
  // Run AlteredAccess/scripts/keycloak-setup.mjs --apply locally to test FGAP v2.
  "altered-access-svc": {
    clientId: "altered-access-svc",
    name: "Altered Access (service account)",
    enabled: true,
    alwaysDisplayInConsole: false,
    clientAuthenticatorType: "client-secret",
    secret: "dev-altered-access-svc-secret",
    redirectUris: [],
    webOrigins: [],
    bearerOnly: false,
    consentRequired: false,
    standardFlowEnabled: false,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: false,
    serviceAccountsEnabled: true,
    publicClient: false,
    frontchannelLogout: false,
    protocol: "openid-connect",
    attributes: {},
    authenticationFlowBindingOverrides: {},
    fullScopeAllowed: false,
    // Both `roles` (for `resource_access.realm-management.roles`) and
    // `kc-admin-api` (Admin REST API audience required by Keycloak 26.8.4) must
    // be default scopes for bare `client_credentials` token requests.
    defaultClientScopes: ["basic", "service_account", "roles", "kc-admin-api"],
    optionalClientScopes: [],
  },
  // Used by TumultEngine / Altered Arena (AlteredClient/deploy/Caddyfile adds the
  // secret via HTTP Basic on /oidc/token and /oidc/revoke). Confidential, PKCE S256.
  // `roles` MUST be a default client scope so `tumult-beta` and `tumult-all-replays`
  // are present in `realm_access.roles`. `fullScopeAllowed: false` with explicit
  // REALM_SCOPE_MAPPINGS limits emitted roles to those two (matching
  // scripts/realm-groups.mjs) and removes Keycloak 26.8's deprecation warning;
  // `offline_access` keeps working via its own client-scope role mapping.
  "altered-reunion-client": {
    clientId: "altered-reunion-client",
    name: "Altered Arena (app)",
    enabled: true,
    alwaysDisplayInConsole: false,
    clientAuthenticatorType: "client-secret",
    secret: "dev-tumult-client-secret",
    redirectUris: [
      "https://tumult.altered.local.gd/*",
      "http://tumult.altered.local.gd:8012/*",
      "http://localhost:8012/*",
      "http://localhost:4200/auth/callback",
      "http://127.0.0.1:4200/auth/callback",
      "fr.yutsa.alteredarena:/auth/callback",
    ],
    webOrigins: ["+"],
    bearerOnly: false,
    consentRequired: false,
    standardFlowEnabled: true,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: true,
    serviceAccountsEnabled: false,
    publicClient: false,
    frontchannelLogout: true,
    protocol: "openid-connect",
    attributes: {
      "pkce.code.challenge.method": "S256",
      "post.logout.redirect.uris": "+",
    },
    authenticationFlowBindingOverrides: {},
    fullScopeAllowed: false,
    protocolMappers: [
      {
        name: "pseudo",
        protocol: "openid-connect",
        protocolMapper: "oidc-usermodel-attribute-mapper",
        consentRequired: false,
        config: {
          "user.attribute": "pseudo",
          "claim.name": "pseudo",
          "jsonType.label": "String",
          "id.token.claim": "true",
          "access.token.claim": "true",
          "userinfo.token.claim": "true",
          "introspection.token.claim": "true",
        },
      },
    ],
    defaultClientScopes: [
      "web-origins",
      "basic",
      "acr",
      "profile",
      "roles",
      "email",
    ],
    optionalClientScopes: [
      "offline_access",
      ...APP_OPTIONAL_SCOPES,
    ],
  },
};

// Keycloak's built-in clients (kept so the account console etc. work out of the
// box) plus the dev-only example client and the application clients above.
const KEPT_CLIENTS = new Set([
  "account",
  "account-console",
  "admin-cli",
  "broker",
  "realm-management",
  "security-admin-console",
  "localhost-test",
  ...Object.keys(CLIENT_OVERRIDES),
  ...Object.keys(DEV_CLIENTS),
]);

// Required OIDC client scopes ensured in the realm if missing from a raw export.
const REQUIRED_CLIENT_SCOPES = [
  // Built-in Keycloak 26.8.2+ scope (CVE-2026-127227): adds the Admin REST API
  // base URL to `aud` so Admin API clients pass audience validation. Kept out of
  // APP_OPTIONAL_SCOPES because only Admin API clients should receive it.
  {
    name: "kc-admin-api",
    description:
      "Grants access to the Keycloak Admin REST API by adding its required audience to the token",
    protocol: "openid-connect",
    attributes: {
      "include.in.token.scope": "true",
      "display.on.consent.screen": "false",
    },
    protocolMappers: [
      {
        name: "admin-api-audience",
        protocol: "openid-connect",
        protocolMapper: "oidc-admin-api-audience-mapper",
        consentRequired: false,
        config: {
          "lightweight.claim": "true",
          "introspection.token.claim": "true",
          "access.token.claim": "true",
        },
      },
    ],
  },
  {
    name: "bga-game-history",
    description: "Having access to all BGA history",
    protocol: "openid-connect",
    attributes: {
      "include.in.token.scope": "true",
      "display.on.consent.screen": "true",
      "gui.order": "",
      "consent.screen.text": "${bgaGameHistoryConsentText}",
      "include.in.openid.provider.metadata": "true",
    },
  },
  {
    name: "read-decks",
    description: "Right to get users decks",
    protocol: "openid-connect",
    attributes: {
      "include.in.token.scope": "true",
      "display.on.consent.screen": "true",
      "gui.order": "",
      "consent.screen.text": "${readDeckConsentText}",
      "include.in.openid.provider.metadata": "true",
    },
  },
  {
    name: "write-deck",
    description: "Right to write user decks",
    protocol: "openid-connect",
    attributes: {
      "include.in.token.scope": "true",
      "display.on.consent.screen": "true",
      "gui.order": "",
      "consent.screen.text": "${writeDeckConsentText}",
      "include.in.openid.provider.metadata": "true",
    },
  },
  {
    name: "read-collection",
    description: "Right to read the collection",
    protocol: "openid-connect",
    attributes: {
      "include.in.token.scope": "true",
      "display.on.consent.screen": "true",
      "gui.order": "",
      "consent.screen.text": "${readCollectionConsentText}",
      "include.in.openid.provider.metadata": "true",
    },
  },
];

// Realm roles matching AlteredAuth/scripts/realm-groups.mjs and
// AlteredAccess/scripts/keycloak-setup.mjs.
const ORG_ROLES = [
  {
    name: "access-board",
    description: "Manage the members of the organisation groups, except the board",
  },
  {
    name: "access-management",
    description: "Manage the members of the teams one is in",
  },
  {
    name: "access-developer",
    description: "Manage the beta testers",
  },
  {
    name: "tumult-beta",
    description: "Use the game app (Altered Arena) during its closed beta",
  },
  {
    name: "tumult-all-replays",
    description: "Open the replay of any archived game in the game app, not only the games one played",
  },
  {
    name: "ownership-rewards",
    description: "Give rewards in AlteredOwnership, production",
  },
  {
    name: "ownership-rewards-preprod",
    description: "Give rewards in AlteredOwnership, preprod",
  },
  {
    name: "cards-edit",
    description: "Edit the card referential (cards, effects, sets, lore, rulings) and publish it",
  },
  {
    name: "cards-lore",
    description: "Edit the lore of the cards, and nothing else of them",
  },
  {
    name: "cards-bans",
    description: "Edit the ban lists, the formats and their seasons",
  },
];

// Organisation groups matching AlteredAuth/scripts/realm-groups.mjs,
// AlteredAccess/src/Access/appsettings.json, and keycloak-setup.mjs.
const ORG_GROUPS = [
  {
    name: "board",
    realmRoles: [
      "access-board",
      "tumult-beta",
      "ownership-rewards",
      "ownership-rewards-preprod",
      "cards-edit",
      "cards-bans",
    ],
  },
  {
    name: "management",
    realmRoles: ["access-management"],
  },
  {
    name: "lore-team",
    realmRoles: ["cards-lore"],
  },
  {
    name: "developer-team",
    realmRoles: [
      "access-developer",
      "tumult-beta",
      "tumult-all-replays",
      "ownership-rewards-preprod",
      "cards-edit",
    ],
  },
  {
    name: "communication-team",
    realmRoles: [],
  },
  {
    name: "organized-play-team",
    realmRoles: ["cards-bans"],
  },
  {
    name: "beta-tester",
    realmRoles: ["tumult-beta"],
  },
];

// Scope mappings required for clients with fullScopeAllowed: false.
const REALM_SCOPE_MAPPINGS = [
  {
    client: "altered-access-web",
    roles: ["access-board", "access-management", "access-developer"],
  },
  {
    client: "altered-reunion-client",
    roles: ["tumult-beta", "tumult-all-replays"],
  },
  {
    client: "main-site",
    roles: ["cards-edit", "cards-lore", "cards-bans"],
  },
];

const CLIENT_SCOPE_MAPPINGS = {
  "realm-management": [
    {
      client: "altered-access-svc",
      roles: ["view-users", "manage-users"],
    },
    {
      client: "players-readonly-svc",
      roles: ["view-users"],
    },
  ],
};

// Local Mailpit SMTP config (verifyEmail is enabled; seeded users are verified).
const DEV_SMTP_SERVER = {
  host: "altered-mailpit",
  port: "1025",
  from: "noreply@altered.local.gd",
  fromDisplayName: "Altered Local",
  auth: "false",
  ssl: "false",
  starttls: "false",
};

// Test users seeded into the realm. Each carries a FIXED id (= the Keycloak user
// id / JWT "sub"), so apps that key off keycloakId stay stable across a realm
// wipe + reimport. (stripIds removes ids everywhere; we restore these after.)
const TEST_USERS = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    username: "alice",
    email: "alice@example.test",
    firstName: "Alice",
    lastName: "Tester",
    enabled: true,
    emailVerified: true,
    // "pseudo" is a required user-profile attribute (and a token claim apps rely
    // on); without it the account is "not fully set up" and login fails. Same goes
    // for "birthDate" (min-age 16 gate) — seed a fixed adult date so the verify-
    // profile prompt never interrupts the seeded test users.
    // "locale" drives the user's language; the `profile` scope's locale mapper
    // surfaces it as the `locale` claim in the id/access tokens the APIs read.
    attributes: { pseudo: ["alice"], birthDate: ["1990-05-15"], locale: ["en"] },
    // The realm default role carries the "account" client roles (view-profile /
    // manage-account). Seeded users injected via import don't get it automatically,
    // so without this they'd hit 401 on the account console. Name is "altered" (not
    // "players") because the realm was renamed but the default role kept its name.
    realmRoles: ["default-roles-altered"],
    // Member of /board so alice carries access-board, tumult-beta, ownership-rewards*,
    // cards-edit and cards-bans (the whole card referential in the website admin).
    groups: ["/board"],
    credentials: [{ type: "password", value: "TestPassword1234", temporary: false }],
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    username: "bob",
    email: "bob@example.test",
    firstName: "Bob",
    lastName: "Tester",
    enabled: true,
    emailVerified: true,
    attributes: { pseudo: ["bob"], birthDate: ["1988-11-02"], locale: ["fr"] },
    realmRoles: ["default-roles-altered"],
    credentials: [{ type: "password", value: "TestPassword1234", temporary: false }],
  },
  {
    id: "33333333-3333-3333-3333-333333333333",
    username: "carol",
    email: "carol@example.test",
    firstName: "Carol",
    lastName: "Tester",
    enabled: true,
    emailVerified: true,
    attributes: { pseudo: ["carol"], birthDate: ["1992-03-20"], locale: ["en"] },
    realmRoles: ["default-roles-altered"],
    credentials: [{ type: "password", value: "TestPassword1234", temporary: false }],
  },
];

// Service account users for dev-added confidential clients.
const SEEDED_SERVICE_ACCOUNTS = [
  {
    username: "service-account-altered-access-svc",
    emailVerified: false,
    enabled: true,
    totp: false,
    serviceAccountClientId: "altered-access-svc",
    disableableCredentialTypes: [],
    requiredActions: [],
    realmRoles: [],
    clientRoles: {
      "realm-management": ["view-users", "manage-users"],
    },
    notBefore: 0,
    groups: [],
  },
];

// Recursively strip every "id" field so Keycloak regenerates fresh UUIDs on
// import. (Seeded user ids are restored afterwards — see below.)
function stripIds(node) {
  if (Array.isArray(node)) return node.map(stripIds);
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "id" || k === "containerId") continue;
      out[k] = stripIds(v);
    }
    return out;
  }
  return node;
}

function addUnique(list, items) {
  const target = Array.isArray(list) ? list : [];
  for (const item of items) {
    if (!target.includes(item)) target.push(item);
  }
  return target;
}

function applyClientOverride(client, overrides) {
  const {
    attributes,
    ensureDefaultClientScopes,
    ensureOptionalClientScopes,
    ...rest
  } = overrides;
  Object.assign(client, rest);
  if (attributes) client.attributes = { ...client.attributes, ...attributes };
  if (ensureDefaultClientScopes) {
    client.defaultClientScopes = addUnique(
      client.defaultClientScopes,
      ensureDefaultClientScopes
    );
    if (Array.isArray(client.optionalClientScopes)) {
      const defaults = new Set(client.defaultClientScopes);
      client.optionalClientScopes = client.optionalClientScopes.filter(
        (s) => !defaults.has(s)
      );
    }
  }
  if (ensureOptionalClientScopes) {
    const defaults = new Set(client.defaultClientScopes || []);
    client.optionalClientScopes = addUnique(
      client.optionalClientScopes,
      ensureOptionalClientScopes.filter((s) => !defaults.has(s))
    );
  }
}

function ensureClientScopes(realm) {
  realm.clientScopes = Array.isArray(realm.clientScopes) ? realm.clientScopes : [];
  for (const scope of REQUIRED_CLIENT_SCOPES) {
    if (!realm.clientScopes.some((s) => s.name === scope.name)) {
      realm.clientScopes.push(structuredClone(scope));
    }
  }
  realm.defaultOptionalClientScopes = addUnique(
    realm.defaultOptionalClientScopes,
    APP_OPTIONAL_SCOPES
  );
}

function ensureClients(realm) {
  realm.clients = (realm.clients || []).filter((c) => KEPT_CLIENTS.has(c.clientId));

  // Override redirect URIs / web origins / secret (and any other listed field) so
  // re-imports keep stable local values without leaking prod URLs.
  for (const client of realm.clients) {
    const overrides = CLIENT_OVERRIDES[client.clientId];
    if (overrides) applyClientOverride(client, overrides);
  }

  // Upsert dev-required clients (preserving any extra non-conflicting fields if
  // they already existed in the input export).
  for (const [clientId, def] of Object.entries(DEV_CLIENTS)) {
    const existing = realm.clients.find((c) => c.clientId === clientId);
    if (existing) {
      applyClientOverride(existing, def);
    } else {
      realm.clients.push(structuredClone(def));
    }
  }
}

function ensureRolesAndGroups(realm) {
  realm.roles = realm.roles || {};
  realm.roles.realm = Array.isArray(realm.roles.realm) ? realm.roles.realm : [];
  for (const role of ORG_ROLES) {
    const existing = realm.roles.realm.find((r) => r.name === role.name);
    if (existing) {
      existing.description = role.description;
    } else {
      realm.roles.realm.push({
        name: role.name,
        description: role.description,
        composite: false,
        clientRole: false,
        attributes: {},
      });
    }
  }

  realm.roles.client = realm.roles.client || {};
  for (const name of Object.keys(realm.roles.client)) {
    if (!KEPT_CLIENTS.has(name)) delete realm.roles.client[name];
  }
  for (const clientId of Object.keys(DEV_CLIENTS)) {
    if (!Array.isArray(realm.roles.client[clientId])) {
      realm.roles.client[clientId] = [];
    }
  }

  realm.groups = Array.isArray(realm.groups) ? realm.groups : [];
  for (const group of ORG_GROUPS) {
    const existing = realm.groups.find((g) => g.name === group.name);
    if (existing) {
      existing.path = `/${group.name}`;
      existing.realmRoles = [...group.realmRoles];
      existing.attributes = existing.attributes || {};
      existing.clientRoles = existing.clientRoles || {};
      existing.subGroups = existing.subGroups || [];
    } else {
      realm.groups.push({
        name: group.name,
        path: `/${group.name}`,
        attributes: {},
        realmRoles: [...group.realmRoles],
        clientRoles: {},
        subGroups: [],
      });
    }
  }
}

function ensureScopeMappings(realm) {
  realm.scopeMappings = Array.isArray(realm.scopeMappings) ? realm.scopeMappings : [];
  for (const mapping of REALM_SCOPE_MAPPINGS) {
    const existing = realm.scopeMappings.find((m) => m.client === mapping.client);
    if (existing) {
      existing.roles = [...mapping.roles];
    } else {
      realm.scopeMappings.push({ client: mapping.client, roles: [...mapping.roles] });
    }
  }

  realm.clientScopeMappings = realm.clientScopeMappings || {};
  for (const [ownerClient, entries] of Object.entries(CLIENT_SCOPE_MAPPINGS)) {
    const list = Array.isArray(realm.clientScopeMappings[ownerClient])
      ? realm.clientScopeMappings[ownerClient]
      : [];
    for (const mapping of entries) {
      const existing = list.find((m) => m.client === mapping.client);
      if (existing) {
        existing.roles = [...mapping.roles];
      } else {
        list.push({ client: mapping.client, roles: [...mapping.roles] });
      }
    }
    realm.clientScopeMappings[ownerClient] = list;
  }
}

const raw = JSON.parse(fs.readFileSync(INPUT, "utf8"));

ensureClientScopes(raw);
ensureClients(raw);
ensureRolesAndGroups(raw);
ensureScopeMappings(raw);

// Drop built-in auth flows & authenticator configs (Keycloak recreates them).
raw.authenticationFlows = (raw.authenticationFlows || []).filter((f) => !f.builtIn);
if (raw.authenticationFlows.length === 0) delete raw.authenticationFlows;
delete raw.authenticatorConfig;

// Local Mailpit SMTP & email verification (all seeded users are emailVerified: true).
raw.smtpServer = { ...DEV_SMTP_SERVER };
raw.verifyEmail = true;
raw.sslRequired = "external";

// Use the custom account console (altered-account-ui JAR baked into the image,
// see build/Dockerfile) instead of the stock keycloak.v3 one. Pinned here so a
// realm re-import doesn't silently fall back to the stock template.
raw.accountTheme = "altered-account";

// Drop service-account users orphaned by the client filter above, plus any prior
// copy of our seeded users/service accounts (matched by username) so the seed wins.
const seededUsernames = new Set([
  ...TEST_USERS.map((u) => u.username),
  ...SEEDED_SERVICE_ACCOUNTS.map((u) => u.username),
]);
raw.users = (raw.users || []).filter(
  (u) =>
    (!u.serviceAccountClientId || KEPT_CLIENTS.has(u.serviceAccountClientId)) &&
    !seededUsernames.has(u.username)
);

// Service accounts cannot complete interactive required actions (e.g. stale
// TERMS_AND_CONDITIONS carried over from a prod realm export).
for (const user of raw.users) {
  if (user.serviceAccountClientId) {
    user.requiredActions = [];
  }
}

// Seed the test users and dev service accounts.
raw.users = [...raw.users, ...SEEDED_SERVICE_ACCOUNTS, ...TEST_USERS];

const cleaned = stripIds(raw);

// Restore the FIXED ids for seeded users (stripIds removed them).
for (const user of TEST_USERS) {
  if (!user.id) continue;
  const target = cleaned.users.find((u) => u.username === user.username);
  if (target) target.id = user.id;
}

fs.writeFileSync(OUTPUT, JSON.stringify(cleaned, null, 2) + "\n");
console.log(
  `Read ${path.basename(INPUT)} -> wrote ${OUTPUT} (${fs.statSync(OUTPUT).size} bytes)`
);
