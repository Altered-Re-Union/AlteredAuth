---
name: dev-environment-build
description: How AlteredAuth themes reach a running Keycloak in the dev environment (account-console JAR is baked into Docker; login themes are bind-mounted live)
metadata:
  type: project
---

The user runs Keycloak via a sibling repo `altered-dev-environment` (.NET Aspire,
`apphost.cs`, launched with `run.ps1`/`run.sh`). Its `Repo("AlteredAuth")` uses
the local checkout at `../AlteredAuth` (parent-of-dev-env dir) if present,
otherwise shallow-clones from GitHub — so local uncommitted edits ARE used.

It `AddDockerfile("altered-auth", AlteredAuth/build)` → builds `build/Dockerfile`.

**Key consequence for theme changes:**
- `build/themes/` (the `altered` login + email themes) is **bind-mounted** into
  `/opt/keycloak/themes` with theme cache disabled
  (`KC_SPI_THEME_CACHE_THEMES=false`), so edits show up on **page reload** — no
  rebuild.
- The **account-console** theme (`build/account-console`, theme name
  `altered-account`) is compiled by Maven into a JAR that is **baked into the
  Docker image** (not bind-mounted). So any change there — incl.
  `public/css/account.css`, `index.ftl`, `theme.properties`, `src/*` — needs a
  **Docker image rebuild** (re-run the Aspire host), then a hard refresh.

When a CSS/overlay change "doesn't apply", first rule out a stale Docker image.
Verify by opening the served `.../account/altered-account/css/account.css` URL
and grepping for the expected rule.
