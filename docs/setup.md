# Development Setup

## Prerequisites

- Node.js 24.x (repository standard)
- pnpm 10.x
- Docker Desktop

## Connect to Vercel

1. Install the Vercel CLI with `pnpm add --global vercel`.
2. Load the account profiles with `source ~/automations/vercel/profiles.zsh` and sign in with `vercel-findmydoc login`.
3. If you need a project link, run `vercel-findmydoc link --project findmydoc-portal --scope findmydoc --yes`.

Preview email operators need access to the project's Preview settings.
The [recipient CLI](./engineering/transactional-email-lettermint-delivery-edge.md#preview-recipient-allowlist)
uses targeted reads without a local project link. Do not pull the Preview environment into a checkout. It
contains readable test addresses and operator credentials.

## Local Development

### Adopt a Product UI Copy release

The Website pins an exact version of `@findmydoc-platform/ui-copy`. Dependabot checks for releases during the weekly
npm run and proposes Copy updates in a dedicated pull request. Copy has no Dependabot cooldown and requires manual
review and merge. Dependabot and CI use the existing
[private package credentials](./engineering/transactional-email-platform-foundation.md#private-package-installation).
The account behind `GH_PACKAGES_READ_TOKEN` needs read access to Copy.

For an urgent correction, use a maintainer branch and set `UI_COPY_VERSION` to the published version. Load
`NODE_AUTH_TOKEN` using the same local private package setup. Update the dependency and validate the resulting lockfile.

```bash
pnpm add --save-exact --lockfile-only "@findmydoc-platform/ui-copy@$UI_COPY_VERSION"
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm deps:dedupe:check
```

Review `package.json` and `pnpm-lock.yaml` together. Use a trusted Website pull request for Preview acceptance.
When a Dependabot proposal needs a PR Preview, carry its version and lockfile updates to a maintainer branch.
The reviewed Website version reaches production through the joint platform release.

### Adopt an AI image disclosure plugin release

The Website pins `@findmydoc-platform/payload-ai-image-disclosure` in `package.json` and `pnpm-lock.yaml`. The package
comes from the [private Payload plugin monorepo](https://github.com/findmydoc-platform/payload-plugins). Local builds,
CI, and hosted builds use the existing
[private package credentials](./engineering/transactional-email-platform-foundation.md#private-package-installation).
The account behind `GH_PACKAGES_READ_TOKEN` needs read access to the disclosure package. Keep the package's GitHub
Actions access grant to the public Website repository disabled.

Update both dependency files to the exact published version. Run `pnpm install --frozen-lockfile --strict-peer-dependencies`
to verify the update. If the plugin changes the Payload schema, run `pnpm generate` and follow the
[migration workflow](#migrations). The Website pins a compatible `@contentauth/c2pa-node` version as a direct runtime
dependency. Keep its install script enabled in `pnpm.onlyBuiltDependencies` and its entry in Next.js
`serverExternalPackages` so the production build can load and trace the native binary.

### Environment Mode Matrix

The repository supports `local`, `hybrid`, and `cloud` operation with the same codebase.

| Mode | Database | Storage | Key Env Signals |
| --- | --- | --- | --- |
| `local` | Local Postgres (Docker) | Local S3Mock | `DATABASE_URI` points to local DB; Docker Compose runs S3Mock |
| `hybrid` | Remote Postgres (often Supabase) | Local S3Mock | `DATABASE_URI` points to remote DB; development media remains local |
| `cloud` | Supabase transaction pooler for runtime; direct Postgres for operations | S3-compatible | `DATABASE_URI` uses port `6543`; `DATABASE_DIRECT_URI` is available only to approved database operations |

The S3 adapter is active in every runtime. Preview and production fail fast if their required S3 variables are missing.

Runtime code reads only `DATABASE_URI`. Vercel preview and production require it to use the Supabase transaction pooler
on port `6543`. Migrations, backups, and focused database tools use `DATABASE_DIRECT_URI`; do not add that variable to
Vercel runtime or build environments. See
[Database Runtime Connections](./engineering/database-runtime-connections.md) for the complete contract.

### Clinic Dashboard Redirect Origin

Set the server-only `CLINIC_DASHBOARD_URL` to the exact Clinic Dashboard origin. Clinic staff invitations and eligible
clinic password resets use this origin for their callback links.

```bash
CLINIC_DASHBOARD_URL=http://localhost:3000
```

The value must be an absolute HTTP(S) origin without credentials, path, query, or fragment. Configure the matching
preview and production origins in their environment settings; do not expose this variable through a `NEXT_PUBLIC_`
name.

Hosted deployments use this required matrix:

| Deployment | `CLINIC_DASHBOARD_URL` |
| --- | --- |
| Preview | `https://clinics.preview.findmydoc.eu` |
| Production | `https://clinics.findmydoc.eu` |

Vercel runs `node scripts/validate-clinic-dashboard-deployment-env.mjs` before migrations and the Next.js build.
Preview and production deployments fail when the value is missing, is not an exact HTTPS origin, or differs from the
approved origin above. Production environment changes remain a separately approved operator action.

### Codegen (required after schema/plugin changes)

This repo uses a single command to regenerate all generated Payload artifacts (admin import map + TypeScript types):

- `pnpm generate`

Run this after changing Payload config/plugins, collection schemas, or when your branch pulls in Payload-related dependency updates.

### Run Local Dev in Preview Runtime

Use preview runtime when you want to simulate hosted preview behavior locally:

```bash
pnpm dev:redirect-blocker
```

This command sets:
- `DEPLOYMENT_ENVIRONMENT=preview`
- `NEXT_PUBLIC_DEPLOYMENT_ENV=preview`

Result:
- Preview-specific runtime policy applies, including search-index blocking and preview admin recovery.

See also:
- [Features: Preview Access Policy](./features.md#preview-access-policy)

### Mobile Testing Over LAN or VPN

Next.js blocks cross-origin development resources such as `/_next/webpack-hmr` unless the browser host is allowed. The local dev config automatically allows the machine's active RFC1918 IPv4 LAN addresses, so testing on a phone via `http://192.168.x.x:3000` works after the dev server starts.

For VPN hostnames, set your own local value in `.env`:

```bash
NEXT_ALLOWED_DEV_ORIGINS=your-machine.example.test
```

Use hostnames only, without `http://` and without `:3000`. Separate multiple hosts with commas. Keep personal VPN hostnames in `.env`; `.env` and local override files are ignored by Git. Restart `pnpm dev` after changing the value.

### Migrations

This repository uses an explicit migration-first workflow in every environment.

- **Default local behavior**:

  Schema push is disabled by default (`PAYLOAD_DB_PUSH=false`).

- **Required developer flow**:

  1. Create a new migration: `pnpm payload migrate:create <name>`
  2. Apply pending migrations locally: `bash .codex/scripts/payload-migration.sh migrate`
  3. Verify migration status: `bash .codex/scripts/payload-migration.sh migrate:status`
  4. Commit the generated files in `src/migrations/**`

- **CI/CD enforcement**:

  - DB Quality fails if Payload can generate a migration but no migration files were committed.
  - DB Quality runs `pnpm payload migrate:status` after applying migrations for DB-relevant changes.
  - `pnpm run ci` routes migrations through the guarded helper and fails closed in a hosted environment without
    `DATABASE_DIRECT_URI`.
  - Preview release automation still needs an approved migration-before-deploy step that supplies the direct
    connection only to the migration process. Production remains a separate release gate.

- **Optional local experimentation only**:

  You may temporarily set `PAYLOAD_DB_PUSH=true` on a throwaway local database, but this must not be used for shared or deployed environments.

For the complete release sequence, see [Deployment & Migration Runbook](./deployment-runbook.md).

### Seed

Use the Developer Dashboard for day-to-day seed execution.

After logging in at [http://localhost:3000/admin](http://localhost:3000/admin):

1. Navigate to the admin start page and locate the **Developer seeding** widget.
2. Click **Seed Baseline** to queue the required reference data.
3. (Local / non-production only) Click **Seed Demo (Reset)** to clear demo collections and queue sample content.
4. The widget refreshes automatically while a run is active; review the progress bar, job cards, and logs in the widget console.

Notes:
* Baseline seeding never deletes data; repeated runs should show 0 created if nothing changed.
* Demo reset is destructive to demo collections only and is disabled in production.
* Only platform basic users can access seed actions and logs in the widget.
* `/api/seed` POST is the dashboard entrypoint; it queues jobs instead of running the full seed synchronously.
* The dashboard stores only the active `runId` in the browser and restores only active run state from the server after reload.
* Terminal runs are cleared from browser storage and are not restored after reload.
* Media-heavy jobs are chunked automatically, so the dashboard can keep polling while the queue advances.
* No external cron worker is needed for the current seed flow.
* Full policy, error handling tiers, and collection ordering: see the [Seeding System](./seeding.md) documentation.

### MCP (AI tools)

To use findmydoc's Model Context Protocol (MCP) server with developer tools (VS Code, Claude, etc.), you’ll need an MCP API key (platform staff only) and a client configuration.

See: [MCP integration](./integrations/mcp.md)

### Payload API routes (avoid shadowing)

Payload’s REST API is served by the catch‑all route under [src/app/(payload)/api/[...slug]/route.ts](../src/app/(payload)/api/[...slug]/route.ts). Avoid adding per‑collection Next.js routes under `/api/<collection>` (for example `/api/platformStaff`), because those **shadow** the catch‑all route and can cause admin UI relationship lookups to 404.

If you need custom Next.js API endpoints, use non‑conflicting paths (e.g. `/api/auth/**`, `/api/form-bridge/**`). Only shadow Payload’s routes with a clear, documented rationale and verify the admin UI still resolves relationship fields correctly.


Form Bridge prepares deployment access in its server route after validating the request origin. Its explicit
request context carries same-origin cookies, application authorization, and the current Function's
`x-vercel-oidc-token` as `x-vercel-trusted-oidc-idp-token` to the forms lookup and submission APIs. These inner
requests reject redirects. The shared form utilities read no server credentials, so browser imports remain safe.
Incoming trusted-source credentials from another project are not reused as the Website's workload identity.
Vercel OIDC Federation and the Website's effective Trusted Sources policy must permit these self-calls before
native deployment protection is activated. See [Vercel OIDC](https://vercel.com/docs/oidc) and
[Trusted Sources](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/trusted-sources).

### Platform Admin Users

Public first-admin registration is disabled. Provision platform admins through the private `ops` repository workflow.

The website runtime returns `404` for public first-admin bootstrap routes.

### Test staff sign-in in Development

For ordinary offline work, keep using `pnpm dev`. To test Google sign-in, use a reviewed checkout with local
Postgres. Use the shared Supabase Staging URL and publishable key for `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY`.
Set `DEPLOYMENT_ENVIRONMENT=development` and `NEXT_PUBLIC_SERVER_URL=http://localhost:3000`.
If set, `NEXT_PUBLIC_DEPLOYMENT_ENV`, `NEXT_PUBLIC_VERCEL_ENV` and `VERCEL_TARGET_ENV` must also be `development`.

To sign in to Admin with a password, you need an existing local `platformStaff` record for your Supabase user ID.
For Google, use an active primary Workspace account. Assign one direct role group for a predictable test.
The [first eligible sign-in](./security/supabase-provisioning.md#first-workspace-sign-in) can create the local
record. An existing record must match the Supabase user ID and primary email address. Check the
[role rules](./security/authentication-system.md#workspace-role-changes) before changing group membership.
A downgrade or a switch between specialist roles clears additional capabilities.

Development and protected Preview both need the matching Staging `SUPABASE_SERVICE_ROLE_KEY` on the server
to classify an eligible Google account for the first time. Even with local Postgres, this writes
`app_metadata.user_type` as `platform` in the shared Supabase Staging project. If the key is missing or the
server cannot confirm the update, sign-in fails. Accounts already classified as `platform` skip this write.

If your development environment lacks any of the six public
[Workspace settings](./security/authentication-system.md#google-workspace-for-staff-sign-in), export the five
entries in `values.developmentVariables` from the approved
[Ops Development plan](https://github.com/findmydoc-platform/ops/blob/main/docs/website-workspace-access.md#prepare-the-development-identity)
and export `GOOGLE_WORKSPACE_CLIENT_ID` with the value of `values.oauthClientId`. You do not need to rerun the plan.

With [Vercel access](#connect-to-vercel) and `jq` installed, run this in zsh. It passes a fresh
[project OIDC token](https://vercel.com/docs/rest-api/projects/generate-a-project-oidc-token) to the dev server only.
Never print the token or save it in a file.

```zsh
(
  set +x
  set -eo pipefail
  unset VERCEL_TOKEN VERCEL_OIDC_TOKEN development_oidc
  source "$HOME/automations/vercel/profiles.zsh" || exit 1
  (( $+functions[vercel-findmydoc] )) || exit 1
  development_oidc=$(
    vercel-findmydoc api /v1/projects/findmydoc-portal/token \
      --method POST --field source=website-development --team findmydoc --raw </dev/null 2>/dev/null |
      jq -ers 'select(length == 1) | .[0].token | strings | select(test("^\\S+$"))' 2>/dev/null
  ) || {
    print -u2 "Could not obtain a Development token. Check Vercel access and jq."
    exit 1
  }
  VERCEL_ENV=development VERCEL_OIDC_TOKEN="$development_oidc" \
    pnpm dev --hostname 127.0.0.1 --port 3000
)
```

At [Admin login](http://localhost:3000/admin/login), test Google with the primary staff account and password
sign-in with each platform staff alias. Verify the expected role or a role-specific permission for each account.
Sign out before switching accounts or use separate browser sessions. Test patient aliases at the patient login
and clinic staff aliases in the Clinic Dashboard.

The server needs a valid project OIDC token at Google sign-in and for each
[Workspace eligibility recheck](./security/authentication-system.md#workspace-eligibility-during-a-session).
If the token expires, restart the server with the same command. Keep the browser session open to retry
the protected request. Refreshing a Supabase session cannot renew the server's OIDC token.
Password sign-in remains available without it. Test Preview separately on the protected deployment
with its own reader identity.

### Reusable Local Playwright Sessions

For local screenshots, manual QA, and ad-hoc browser automation, reuse a stored Playwright session instead of signing in from scratch every time.

Use an existing local or test platform admin account for this workflow. The shared session helper does not provision or clean up auth users.

Record the shared local admin session:

```bash
pnpm playwright:session:record -- --persona admin
```

This command:

1. opens a headed browser on `http://localhost:3000/admin/login`
2. waits for you to complete the real login flow manually
3. stores the resulting Playwright `storageState` at `output/playwright/sessions/admin.local.json`

Verify an existing local session before using it in screenshots or scripts:

```bash
pnpm playwright:session:check -- --persona admin
```

Reuse the session in local Playwright contexts with:

```ts
const context = await browser.newContext({
  storageState: 'output/playwright/sessions/admin.local.json',
})
```

Supported shared admin journeys can capture deterministic checkpoint screenshots directly:

```bash
pnpm playwright:journey:capture -- --journey admin.clinics.create-draft --persona admin
```

Notes:

- The session file stays local only; `output/playwright/` is already ignored by Git.
- This convention is intended for local development only, not for CI fixtures or committed test assets.
- The automated Playwright smoke and regression lanes are separate from this workflow. They log in with fixed `E2E_*` credentials, expect those Supabase auth users to exist already, and write their own temporary state files under `output/playwright/sessions/*.e2e.json`.
- If the app redirects you back to `/admin/login`, the session is no longer valid. Re-run `pnpm playwright:session:record -- --persona admin`.
- Typical invalidation cases are manual logout, expired Supabase sessions, or switching to a different local environment or base URL.

### Docker

Use Docker Compose to standardize your dev environment:

1. Copy environment variables: `cp .env.example .env`
2. Start services: `docker compose up`.

### Interactive Sessions

For interactive access (e.g., confirming schema changes):

- Payload shell:`docker compose run --rm --service-ports payload`
- Postgres shell:`docker compose run --rm postgres`

Alternatively, use Docker Desktop or `docker exec` to access the containers and their shells.
- **Postgres**: `docker exec -it <container_id> psql -U postgres`
- **Payload**: `docker exec -it <container_id> sh`

![Docker Desktop exec example](images/docker-desktop-exec-example.png)

## Documentation Consistency Check

Run the docs consistency validator before opening a PR:

```bash
pnpm docs:check
```

What it validates:
- broken internal markdown links in `docs/`
- referenced `pnpm` scripts that do not exist in `package.json`
- inline repo path references that no longer exist (placeholder paths are ignored)

CI recommendation:
- add `pnpm docs:check` as a lightweight gate in your docs or PR validation workflow.
