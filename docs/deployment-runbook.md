# Deployment & Migration Runbook

## Goal

Keep schema changes safe and repeatable across local development, preview, and production without destructive resets.

## Core Policy

- All shared schema changes must be committed as Payload migrations in `src/migrations/**`.
- `migrate:fresh` is allowed only for local disposable/test databases.
- Preview and production move forward only through the guarded migration helper with `DATABASE_DIRECT_URI`.
- Vercel runtime uses only the transaction-pooled `DATABASE_URI`; the operations URL must not enter Vercel runtime or build
  environments.
- Long-running seed operations should run through the Developer Dashboard job queue, not request-bound runtime execution.

## When Migrations Run

1. **DB Quality workflow (GitHub Actions)**
   DB Quality starts a local Postgres service, applies migrations, and runs `pnpm payload migrate:status` when DB-relevant files changed.

2. **Pull Request build job (GitHub Actions)**
   The build job starts a local Postgres service and prepares a disposable build database before `pnpm build`. Migration status and schema/migration enforcement live in DB Quality.

3. **Preview deployment (GitHub Actions and Vercel)**
   The GitHub `Preview` environment supplies `DATABASE_DIRECT_URI` while `vercel build --target preview` runs on the
   GitHub runner. The build command applies the guarded pre-deploy migrations and builds the application. GitHub then deploys only
   the prebuilt artifact to Vercel. The operations URL is not forwarded as a Vercel runtime or build variable.

4. **Production deployment (GitHub Actions and Vercel)**
   The configured Production release path is the joint Website and Clinic Dashboard platform release. Ops owns the
   operator procedure in the [internal platform release runbook](https://github.com/findmydoc-platform/ops/blob/main/docs/platform-release.md).
   The [Website release caller](../.github/workflows/platform-release-deploy.yml) accepts the frozen Website commit
   as `target_sha`, the shared version as `platform_version`, and the frozen release plan digest as `plan_digest`.
   Dispatch is restricted to the findmydoc Platform Release GitHub App. The caller invokes the reusable Production
   workflow pinned to an exact commit SHA.

   That workflow uses the GitHub `Production` environment, builds on the GitHub runner, deploys the prebuilt artifact
   to Vercel, and includes an alias step for `findmydoc.eu`. `DATABASE_DIRECT_URI` is supplied only to the guarded
   migration/build process on the runner; it is not forwarded as a Vercel build or runtime variable.

   Hosted builds defer the [Lettermint history contract migration](cutovers/lettermint-event-history.md) until the
   application cutover. DB Quality and local database setup still apply the full migration set.

   These sources establish the configured workflow only. Each operational claim needs separate evidence:

   | Claim | Required evidence |
   | --- | --- |
   | Workflow configured | The caller and the reusable workflow at its exact pinned commit. |
   | Deployment completed successfully | A successful deployment run tied to the frozen SHA, shared version, and deployment. |
   | Domain routing active | A timestamped check that the domain routes to the intended deployment. |
   | Application operating correctly | Timestamped observations of the expected version and relevant application flows. |

   Workflow configuration alone does not verify a successful deployment, active domain routing, or observed operation.

5. **Deployment metadata contract**
   `DEPLOYMENT_ENVIRONMENT` is the single server-side deployment variable used by runtime checks and diagnostics.
   Preview delivery and the pinned Production reusable workflow supply it during build and as a deployment runtime
   override. `VERCEL_ENV` remains the independent hosting check. Local profiles use `development`; the public seeding
   label `NEXT_PUBLIC_DEPLOYMENT_ENV` remains separate. Notification capture still requires its explicit activation.

   The deployment boundary validates the target environment, full commit SHA, and production release version before
   calling Vercel. Its controlled Vercel-stub test verifies the build and runtime values actually passed to the CLI;
   it is not a replacement for validating a real Preview deployment.

## Production staff access

The [Production staff policy](security/authentication-system.md#production-staff-access) needs a decision for
one exact Website deployment. The existing [release caller](../.github/workflows/platform-release-deploy.yml)
does not establish that decision or verify the Directory reader before routing. **Keep the current release serving**
until the approved joint Website and Clinic Dashboard workflow can withhold the Production domains and workers
through verification. A successful build, a provider change or a merged pull request grants no release authority.

### Before the first deployment

1. Complete the joint sign-in acceptance on the release candidate in Development and protected Preview.
   Verify Google, email and password, the five manual aliases with their own roles and recovery flows, and
   the separate automation identity. Record the results privately. Keep those identities out of Production.
2. Use the read-only [Ops check](https://github.com/findmydoc-platform/ops/issues/196) to verify the confirmed
   Supabase email, identity binding and expected Payload role. Have the Workspace administrator independently
   check direct membership of all three role groups. Compare the resulting role with Payload and resolve missing,
   ambiguous or mismatched identities first. Record the existing primary administrator's staff
   ID, subject, role, capabilities and content relationships in the protected release evidence.
3. Confirm the [Workspace eligibility interval](security/authentication-system.md#workspace-eligibility-during-a-session)
   with the owner of the Workspace standard. Verify the approved Website client and exact Production JavaScript
   origin, the Production Supabase project and Google provider, and all three group addresses. Prepare a
   separate keyless Directory reader that requires a Production request's workload identity. Keep Preview
   and pull request deployments outside that trust.
4. Rehearse the provider's controls for direct **Supabase** staff password recovery, existing links and password
   changes with previously issued sessions. Keep pre-cutover access intact. Website enforcement and
   [native mail suppression](security/supabase-native-mail-suppression.md)
   alone cannot prove these controls. Require independent evidence for patient and clinic staff access as well.
   Leave the switch blocked while any of these guarantees is unverified.
5. Rehearse recovery through protected Operations access without a Payload Admin session or a new Google
   sign-in. Verify access to the release records, the Website database through the Local API, prior compatible
   artifacts and the independent identities needed to repair provider and reader configuration. Test how to
   withhold traffic and mail during recovery. The release and the Google-only switch need separate approvals.

### Publish a private decision

The authorized Operations runner uses the frozen Website revision in a fresh process outside Next.js and
Vercel. Check its release plan digest, repository, full commit, version, deployment, team, domains and database
against the independently approved target. The current workflow does not pass a plan digest to the application.
The runner needs the standard Payload runtime configuration and the matching Production values for
`DEPLOYMENT_ENVIRONMENT`, `DEPLOYMENT_COMMIT_SHA`, `RELEASE_VERSION`, `NEXT_PUBLIC_SERVER_URL` and
`NEXT_PUBLIC_SUPABASE_URL`. Never forward a request token or run this operation in the web process.

Use the [private storage functions](../src/auth/actions/protocol/storage.ts) and the
[validated decision type](../src/auth/workspace/staffRelease.ts) directly. No public endpoint, migration or startup
task initializes this record.

1. Initialize `getPayload({ config, disableOnInit: true })` with the frozen Website config. Call
   `protectAuthActionProtocolStorage(payload)` once. This installs the normal write guards without other startup work.
2. Read `readStaffRelease(payload)` and compare the entire decision and revision with the independently approved
   previous state. Only the verified first baseline can start from `null`. Treat unexpected absence, a read
   failure, a different revision or a restored pre-cutover database as a stop condition.
3. Call `publishStaffRelease(payload, expectedRevision, decision)` with the approved revision. All phases require
   `release` with `origin` set to `https://findmydoc.eu`, `commit` as the full lowercase SHA, `version` as
   `vX.Y.Z`, the exact `deployment` ID and the Production Supabase `authOrigin`. The two Google phases also need
   `workspace` with the approved `clientId`, `authOrigin`, `serviceAccount`, workload `audience` and `groups`
   keyed by `admin`, `support` and `content-manager`. These settings must match the runtime.
4. Compare the returned revision and a fresh read with the approved decision. Always close the process's
   Payload instance with `payload.destroy()`. On uncertainty, inspect the committed state before another attempt.
   Keep the approval, previous and new revisions and verification result in the private Operations record.
   Avoid raw credentials, session material and account identifiers in logs or public reports.

### Switch and recover

- **Baseline.** Stage the protected pair, bind the Production reader to the exact approved deployment and verify
  the binding. Before public routing, publish `phase: 'password'` and verify password access and recovery on the
  approved release. Confirm unapproved Google sessions fail on every reachable version. Retire older versions,
  aliases and workers that could bypass the policy.
- **Continuity.** With explicit authorization, publish `phase: 'continuity'` on the same release. Supply the
  current administrator's `admin.id` and `admin.subject`, and `expiresAt` as a future Unix timestamp in milliseconds
  within 30 minutes. Verify a fresh Google sign-in with the original staff ID, role, permissions, content and
  protected API access. Reconfirm independent Operations recovery. If either check is missing, leave the
  password baseline in force. Let the trial expire or explicitly return to `password` before cutover.
  Expiry ends only Google access. Another trial requires a new decision.
- **Cutover.** Require a separate approval with the administrator and recovery evidence while the trial remains
  valid. Pause staff traffic, account automation, mail acceptance and delivery. Drain older deployments, queued
  work, retries, outstanding provider calls and recovery executions. Reconcile uncertain password operations
  under [ADR 034](adrs/034-adr-website-recovery-execution-exclusion.md). Once the provider controls are verified,
  publish `phase: 'google-only'` for that same release and Workspace configuration. This transaction records the
  permanent cutover marker. Check Admin, Holding, draft and direct API access, rejection of prior staff password
  sessions and resets, and patient and clinic access before resuming the joint release.
- **Deployment change.** Stage the new compatible pair without public routing. Hold traffic and stop old workers
  before replacing the sole decision. Rebind the reader and publish the approved phase for the new deployment.
  After cutover this must remain `google-only`. Verify the new decision and deployment, switch both applications
  and only then resume traffic and workers. A request to either deployment during a mismatch loses staff access.
  Do not overlap public access to two deployments or restore an older, less restrictive build.
- **Recovery.** Withhold traffic if the deployment, provider, reader, database or marker is inconsistent.
  Restore the last verified compatible state from independent Operations evidence. A database restore can rewind
  both records. Verify the cutover marker against that evidence before returning traffic. A compatible rollback
  after cutover needs another approved Google-only decision and the corresponding reader binding. A failed
  Google sign-in never authorizes switching back to passwords.

## Publish a protected Workspace Preview

The [staff sign-in contract](security/authentication-system.md) requires the same Google checks and
password access in Development and on the shared Preview. PR deployments and manual runs cannot publish
a Directory grant. Production uses a separate release path.

1. Verify the approved [Preview reader and client](https://github.com/findmydoc-platform/ops/blob/main/.codex/skills/provision-internal-tool-google-auth/references/website-preview.md),
   the six public Preview settings, deployment protection and the firewall. The registered client keeps its
   exact local and shared Preview origins. Preserve the shared Staging provider. Check the existing alias,
   reader policy and signed-in team access before enabling publication.
2. After separate approval, set the GitHub **Preview environment** variable `WEBSITE_PREVIEW_FEDERATION`
   to the approved Google project ID and number separated by a slash. Do not define it at repository or
   organization scope. Never store a Google access token, service-account key, runtime identity token or
   `GOOGLE_WORKSPACE_PREVIEW_ENABLED` in the project configuration.
3. Use a reviewed deployable push to `main` with no alias reservation. The [Preview workflow](../.github/workflows/deploy-preview.yml)
   passes the opt-in to that deployment's runtime and records the originating run. A separate job checks the
   immutable deployment URL, repository, commit, run, active branch tip, team, project and anonymous login
   challenge. It runs only the pinned checkout and Node setup actions and the [publisher](../.github/scripts/deploy/publish-workspace-preview.mjs)
   from that commit. It never installs project packages. Only this job can request the
   [workflow identity](https://docs.github.com/en/actions/reference/security/oidc) for the publisher.
4. Verify the grant and the alias together. The publisher exchanges its identity for a short-lived Google
   credential. It can read and set policy on the dedicated Preview service account, which gives it control
   over who may use that reader. The job preserves its own binding and replaces the previous runtime binding
   with one [Vercel deployment ID](https://vercel.com/docs/oidc/reference). It uses the
   [IAM policy version tag](https://docs.cloud.google.com/iam/docs/reference/rest/v1/projects.serviceAccounts/setIamPolicy)
   to stop concurrent changes. It verifies the new policy before
   [assigning the alias](https://vercel.com/docs/rest-api/aliases/assign-an-alias).
5. Check the delivered version and both sign-in methods, including role restrictions, logout and denied
   access after logout. Check that the preceding and unrelated deployments lack a usable grant. Allow for
   IAM propagation and the lifetime of already issued tokens. A successful job verifies the policy and
   alias only. A real Google sign-in verifies Directory access.

If publication fails, stop new deployments and compare the actual alias, immutable ID and reader policy.
A definite rejection or an aborted request before assignment allows the publisher to restore the previous
grant only if it made the change, the alias still points to the preceding deployment and the policy version
still matches. If the response is lost or ambiguous, the publisher checks the assignment up to three times.
An unresolved assignment requires manual verification without an automatic grant reversal.
If the alias serves the login form anonymously after assignment, the publisher checks the target, grant
and policy version again. If they still match, it revokes only the new runtime grant and verifies removal.
Restore deployment protection and check existing sessions before a retry. Timeouts and server errors alone
cannot establish that the login form is public.
A newer main commit can supersede an in-flight deployment. Use a fresh deployable main push after resolving
the cause. A metadata-only push may skip deployment.

For an approved rollback, disable the publisher opt-in, check queued runs and follow the
[Preview recovery procedure](https://github.com/findmydoc-platform/ops/blob/main/.codex/skills/provision-internal-tool-google-auth/references/website-preview.md#handoff-and-recovery).
Removing a workflow variable alone leaves an existing deployment and its IAM binding in place.
Verify password access and keep Development, the Staging provider and Production unchanged.

## Reserve the shared Preview alias

A trusted deploy-relevant change creates an immutable Website Preview. Only an actual `main` deployment moves
`preview.findmydoc.eu`, and a nonempty `PREVIEW_ALIAS_RESERVATION` prevents that move. A skipped deployment for
documentation, metadata or qualifying test changes leaves the alias in place. The deployment Environment URL
identifies the immutable deployment. The workflow summary reports whether the shared alias changed.
Production and other CI workflows do not read this reservation.

For acceptance that requires a fixed Website/Dashboard pair:

1. Set the Website repository variable to a non-secret purpose and qualified deployment ID, for example:
   `gh variable set PREVIEW_ALIAS_RESERVATION --repo findmydoc-platform/website --body 'acceptance dpl_example'`.
2. Wait for already queued/running Preview workflows to finish. Repository variables are captured by workflow runs;
   setting a reservation does not retroactively stop an older run from assigning the alias.
3. With Workspace publication enabled, reserve the verified live pair in place. A manual switch would detach
   the alias from its approved reader. Use the reviewed publisher for any change of the active pair.
   When Workspace publication is off, assign the approved Website deployment with the named account profile:
   `vercel-findmydoc alias set <qualified-deployment-url> preview.findmydoc.eu --scope findmydoc`.
   Verify the alias target and runtime revision alongside the Dashboard target before collecting acceptance evidence.
4. Leave the reservation in place during acceptance. New immutable deployments continue normally, including those on
   `main`. Their summaries report that the shared alias is reserved.
5. After acceptance, delete the reservation with
   `gh variable delete PREVIEW_ALIAS_RESERVATION --repo findmydoc-platform/website`.
   The next successful push deployment from `main` resumes automatic alias assignment. Deletion alone does not move it.

## Developer Workflow for Schema Changes

1. Change schema-related code (`src/collections/**`, `src/globals/**`, etc.).
2. Generate the migration with `pnpm migration:create <name>`.
3. Apply locally: `bash .codex/scripts/payload-migration.sh migrate`.
4. Verify: `bash .codex/scripts/payload-migration.sh migrate:status`.
5. Commit schema and migration files together.

Usually add at most one new migration per PR. If multiple migrations are needed, explain why in the PR.
6. Open PR and wait for CI gates.

## Production-Safe Schema and Data Changes

Use an expand/backfill/switch/contract flow for changes that rename fields, move data, harden constraints, or remove data.

1. **Expand**: add the new field, table, relation, or nullable/defaulted constraint without removing the old shape.
2. **Backfill**: copy or transform existing data with an idempotent migration or operator script. Re-running the backfill must not corrupt data.
3. **Switch**: update application reads and writes to prefer the new shape. Keep compatibility with the old shape until the active deployment no longer depends on it.
4. **Contract**: remove the old field, table, fallback, or data only in a later release after production has run successfully on the new shape.

Rules:

- Treat field renames as `add new field -> backfill -> switch reads/writes -> drop old field`.
- Introduce required fields as nullable or defaulted first, backfill them, verify null counts, and harden the constraint later.
- Keep destructive SQL (`DROP COLUMN`, `DROP TABLE`, `TRUNCATE`, `DELETE FROM`) out of the first release that introduces replacement storage.
- Document before/after counts for backfills and destructive cleanup.
- Confirm backup / point-in-time recovery before any contract-stage migration that removes production data.
- Before approving a contract migration, verify the running application no longer depends on the removed storage and
  rehearse against a disposable restore. After migration, use a compatible application version. If rollback requires
  deleted data, recover it from the pre-migration backup or roll forward.
- Prefer soft-delete or archival states before hard deletion when business data may still be needed.

### Localized content rollback

Roll back to a compatible application version and keep the expanded schema if a release with localized catalogue labels, clinic or doctor profile content, or editorial landing publication needs to be reverted. The migration rollback guards refuse to drop populated locale and editorial tables. The old application reads its previous fields. Localized edits remain in the expanded tables for the next deployment.

If a later approved migration removes those tables, take or confirm a recoverable backup, record the affected row counts, and rehearse the restore in a disposable environment. To recover deleted data, restore the pre-migration snapshot or use point-in-time recovery to an isolated database and reapply subsequent authorized writes before switching production traffic.

### Controlled cutovers and deferred cleanup

Use a controlled cutover when app versions cannot safely share a write path or an app-only rollback would leave the database in an incompatible state. Define the order of operations, any write pause, the checks required before resuming writes, and the rollback boundary.

Give each controlled cutover or deferred data cleanup its own page in the [cutover archive](./cutovers/README.md). Record what remains in use, who verifies it, and the condition for removing temporary storage or compatibility code. Keep the record after cleanup and link to the evidence that confirms completion.

Production data checks:

- CI must not query production databases.
- Use a backup restore, snapshot, or read replica as the default source for production-shape verification.
- Direct production reads are an exception and require a technically read-only role, bounded `SELECT` queries, and a documented migration decision.

## CI Guardrails

- If schema-related files changed but no migration files were committed, CI runs a Payload alignment check.
- If Payload can generate a migration, CI fails until migration files are committed.
- This catches “forgot migration” issues before preview/production deploys.
- The **DB Quality** workflow always runs a required gate job, while heavy migration checks run only for DB-relevant changes.
- DB Quality applies migrations to a local CI Postgres instance and runs `pnpm payload migrate:status`.
- The advisory migration risk scan warns on destructive or compatibility-sensitive SQL patterns; warnings do not block merges until the policy is intentionally tightened.

## Database Connection Boundary

Application runtime and operational database work use separate connection modes:

- `DATABASE_URI` is the Website runtime connection. On Vercel it must use the Supabase transaction pooler on port
  `6543`.
- `DATABASE_DIRECT_URI` is available only to migrations, backups, and focused database tools.
- The guarded helper sets `PAYLOAD_DATABASE_OPERATION=migration` only in its child process so Payload config accepts
  the operations connection. Do not persist this internal marker in GitHub or Vercel environment configuration.
- Hosted migration commands stop before Payload starts when the operations variable is missing. Local and local-Postgres CI
  commands may use `DATABASE_URI` as a documented fallback.
- Never copy either URL into logs, command arguments, tickets, screenshots, or documentation.

See [Database Runtime Connections](./engineering/database-runtime-connections.md) and
[ADR 027](./adrs/027-adr-database-runtime-connection-modes.md) for the topology, failure contract, and Preview release
boundary.

## Incident/Emergency Rules

- Do not fix production schema drift with `migrate:fresh`.
- Use forward migrations for fixes.
- Ensure database backup / point-in-time recovery is available before production deploys.
- If preview must be reset in an emergency, use the manual **Reset Database** workflow (Preview only).

## Seed Operations Runbook

Use the Developer Dashboard to start baseline or demo runs.

Flow:

1. A platform user clicks **Seed Baseline** or **Seed Demo** in the Developer Dashboard.
2. `POST /api/seed` queues a run and stores the run snapshot under a generated `runId`.
3. The dashboard stores only `runId` locally and restores the exact run from the server after reload.
4. Payload jobs process the queued work in the background until the run reaches a terminal state.

Policy guardrails:

- Baseline is allowed in all runtimes.
- Demo is blocked in production.
- Baseline reset is blocked in production.
- Demo reset is blocked in production.

Endpoint note:
- Use the Developer Dashboard for hosted seed runs so the job invalidates public caches. The direct seed CLI is for local and test databases.
- `POST /api/seed` is the dashboard entrypoint and is available to platform users in `development`, `test`, `preview`, and `production`.
- `GET /api/seed` restores the run snapshot from the server; `GET /api/seed?runId=...` is the exact-run lookup used after reload.

## Next.js 16.2 / Turbopack Incident (March 20, 2026)

Vercel deployments built with Turbopack failed at request time with
`An error occurred while loading the instrumentation hook` and `ERR_REQUIRE_ESM`. The runtime tried to load the
generated ESM instrumentation file with `require()`. Webpack builds avoided this failure. A successful build alone
does not exercise the affected routes.

Keep `next build --webpack` for deployed builds under [ADR 024](./adrs/024-adr-production-build-webpack-fallback.md).
Before removing the fallback, verify a stable Next.js release with at least three consecutive Preview and Production
deployments free of instrumentation errors. Exercise `/admin/login`, `/admin`, and the affected `/api/auth/**` routes
under real Preview traffic. Record deployment IDs, timestamps, and route checks with the qualification results.
Rerun qualification after a relevant Next.js upgrade changes the runtime path. If the error recurs, report it upstream
and open a Vercel support ticket with the affected routes and deployment evidence.

The original incident details and config changes are in the
[frozen incident runbook](https://github.com/findmydoc-platform/website/blob/96a76e77d4b1c2755cc7a1af92220639bd52ea4c/docs/deployment-runbook.md#nextjs-162--turbopack-incident-march-20-2026).
