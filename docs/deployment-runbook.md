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
   Website and Clinic Dashboard ship together. The [Website release caller](../.github/workflows/platform-release-deploy.yml)
   accepts only dispatches from the findmydoc Platform Release GitHub App. It forwards the frozen Website
   commit as `target_sha`, the shared version as `platform_version`, the approved plan digest as `plan_digest`
   and `stage-v1` as `stage_protocol`. Before either dispatch, the
   [release runner](https://github.com/findmydoc-platform/platform-release#caller-and-receipt-contract)
   checks that both callers at the frozen commits and on `main` pin the same approved workflow commit.

   The reusable workflow builds in the GitHub `Production` environment. Only the guarded migration and build
   process on the runner receives `DATABASE_DIRECT_URI`. Keep it out of Vercel build and runtime settings.
   Migrations run while the previous pair still serves traffic. Verify compatibility before dispatch.

   The workflow stages the prebuilt deployment with `--prod --skip-domain` and records a `stage.json` receipt.
   Both custom Production domains stay on the previous pair until Ops promotes the candidates under protection.
   Follow the [Production staff access procedure](#production-staff-access) before dispatch. Only Ops can
   confirm healthy routing for both applications and allow the runner to publish the joint release.

   Hosted builds defer the [Lettermint history contract migration](cutovers/lettermint-event-history.md) until the
   application cutover. DB Quality and local database setup still apply the full migration set.

   Each operational claim needs separate evidence.

   | Claim | Required evidence |
   | --- | --- |
   | Workflow configured | The caller and the reusable workflow at its exact pinned commit. |
   | Pair staged | Two successful workflow runs and matching receipts for the approved plan, commits, version and deployment IDs. |
   | Domain routing active | Timestamped checks that both custom domains serve the intended deployments. |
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

The [Website policy](security/authentication-system.md#production-staff-access) requires a private decision for
one deployment at `https://findmydoc.eu`. Staff access fails closed if the deployment, commit, version or
Supabase project differs. A generated deployment URL cannot replace this origin for acceptance.

A merge or a successful build grants no Production authority. Obtain separate approvals for the joint release,
provider changes, the administrator trial and the permanent switch. The public workflow cannot change Auth
settings, publish a staff decision or open traffic. Ops owns the
[paired release](https://github.com/findmydoc-platform/ops/blob/main/.codex/skills/platform-release/references/paired-production.md)
and the [private staff decisions](https://github.com/findmydoc-platform/ops/blob/main/.codex/skills/platform-release/references/staff-release.md).

### Before the first deployment

1. Complete the [joint acceptance](https://github.com/findmydoc-platform/website/issues/2509) on the release
   candidate in Development and protected Preview. Both retain Google and email/password sign-in. Verify all
   five aliases with their own passwords and roles, account switching, recovery and the separate automation
   identity. Keep test accounts out of Production. Missing evidence blocks rollout.
2. Use the [read-only Ops check](https://github.com/findmydoc-platform/ops/blob/main/README.md#verify-existing-production-staff)
   for each existing staff member. Verify the confirmed Supabase identity, staff classification and Payload role.
   Have the Workspace administrator check direct membership across all three role groups independently.
   Resolve discrepancies. Record the existing administrator's staff ID, subject, role, permissions and content
   relationships privately.
3. Obtain separate Production approval for the [Directory reader](https://github.com/findmydoc-platform/ops/blob/main/.codex/skills/provision-internal-tool-google-auth/references/website-production.md).
   Confirm the scope of its account status and direct group membership reads and the
   [30-minute recheck interval](security/authentication-system.md#workspace-eligibility-during-a-session).
   Prepare a dedicated keyless reader without a runtime grant. Verify the approved Google client, exact
   Production origin, three group addresses and Google provider in the correct Supabase project.
   Preserve the Development and Preview settings and exclude their readers from Production.
4. Rehearse the [Supabase recovery guard](https://github.com/findmydoc-platform/ops/blob/main/docs/staff-recovery.md)
   in an isolated hosted environment. After the simulated switch, confirm that new staff recovery requests
   and existing links fail. Test that neither existing sessions nor new Google sessions can change a staff
   password. Check that patient and clinic staff sign-in and recovery still work. Website denials and
   [mail suppression](security/supabase-native-mail-suppression.md) alone cannot establish provider behavior.
5. Demonstrate that Ops can recover without a Payload Admin session or a new Google sign-in. Verify access to
   the private release records, database and last compatible pair, and the ability to repair the provider
   and reader. Rehearse a failed stage and a partial promotion before starting the release.

### Publish a private decision

Before dispatch, protect generated project and deployment URLs, extra aliases and direct paths for both
applications. These can reach a candidate even with `--skip-domain`. Verify anonymous denial and authorized
access. Confirm both Production domains can stay protected during promotion. Prevent candidate schedules,
workers, retries and mail from starting. If either application cannot be isolated, keep the current pair
serving and stop.

1. Verify the approved plan and content. Match both receipts to the version, frozen commits, run attempts
   and deployment IDs. Check each deployment in its Vercel team and project. Confirm both custom domains
   still serve the previous pair. For a failed stage, resume the same approved plan and content through the
   release runner. Never redispatch a successful application or accept a run title as proof.
2. Hold both Production domains, account automation, mail acceptance and delivery. Drain previous workers,
   requests, queues and retries. Reconcile outstanding provider calls and recovery executions under
   [ADR 034](adrs/034-adr-website-recovery-execution-exclusion.md).
3. Before promotion, test the current pair under this hold. The Clinic Dashboard server at
   `https://clinics.findmydoc.eu` targets only `https://findmydoc.eu` in Production. Send one authorized
   and one unauthorized request from that server. Verify that the [Website API](integrations/clinic-dashboard-api.md)
   receives both, accepts the first and rejects the second. A browser check or a rejection before the API
   cannot prove this. Never reuse Preview credentials. If either check fails or lacks evidence, leave both
   domains on the current pair and stop.
4. Retire incompatible historical access paths. Bind the Production reader only to the exact staged
   Website deployment and verify the binding. Use the private Ops procedure to compare the previous
   [decision and cutover record](../src/auth/actions/protocol/storage.ts)
   with independent evidence. Only a verified first baseline can start without a decision. Review the dry run,
   authorize the exact [phase](../src/auth/workspace/staffRelease.ts) and verify the result in a fresh read.
   Keep approvals, revisions and account details private. No request, migration or startup task selects a phase.
5. Before the first promotion, verify the `password` decision with no recovery guard or cutover marker.
   After cutover, every replacement requires a fresh `google-only` decision, the installed guard and the
   original marker. Promote both approved deployments under protection. Before confirming routing, verify
   that `https://findmydoc.eu` and `https://clinics.findmydoc.eu` serve the new pair. Repeat both server-side
   API checks through these protected Production domains.
   On the password baseline, verify staff sign-in and recovery and rejection of Google staff sessions.

### Switch and recover

- **Administrator trial.** On the same protected pair, obtain approval for `continuity` for one existing
  administrator for at most 30 minutes. Passwords and recovery remain available. Verify a fresh Google
  sign-in against the recorded identity, role, permissions, content and protected API access. Reconfirm
  independent Ops recovery.
- **Permanent switch.** While the trial remains valid, obtain separate approval for the same deployment,
  Supabase project and Workspace settings. Verify the full hold again. Ops installs and verifies the recovery
  guard before publishing `google-only` with the permanent marker. Verify Google access to Admin, Holding,
  drafts and the direct API. Check that the Website rejects old and new staff password sessions, even if
  Supabase issues one. Check staff recovery denial and successful patient and clinic staff sign-in and recovery.
- **Failed or expired trial.** Before guard installation, let the trial expire or approve a return to
  `password`. Complete the joint release only if both applications are healthy, the guard and marker are
  absent and staff password access and recovery pass again. Leave the Google-only switch open.
- **Publication.** An active trial blocks routing confirmation. Under protection, verify the stable policy,
  reader, both domain bindings, access controls, workers and application health. Only an authorized Ops
  confirmation for the current release attempt permits GitHub publication. Resume traffic and workers only
  for the verified pair. Verify both releases, their manifest and the merged Ops archive.
- **Delayed trial.** Use the [merged archive and retained routing evidence](https://github.com/findmydoc-platform/ops/blob/main/.codex/skills/platform-release/references/paired-production.md#interruption-and-later-verification)
  to verify the unchanged pair, project, settings and reader. Protect the pair again. Obtain a new trial
  approval, repeat the administrator check and secure separate switch approval within that trial.
  An unchanged pair needs no redeployment or new routing confirmation.
- **Recovery.** For partial promotion, uncertain state or a guard without a matching decision, keep traffic
  and workers on hold. Reconcile both deployments, the reader, guard, decision and marker with independent
  Ops records. Keep an installed guard in place. A database restore can rewind the cutover evidence.
  Verify it before resuming. After cutover, even a compatible rollback needs a new Google-only decision
  and matching reader binding. A failed Google sign-in never authorizes switching back to passwords.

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
