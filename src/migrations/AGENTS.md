# Payload Migration Rules

## Critical Rules

- Create migration files locally with `pnpm migration:create <name>`. The wrapper runs Payload to generate the migration.
- Usually add at most one new migration per PR. If multiple migrations are needed, explain why in the PR.
- Classify every migration as additive, backfill, constraint-hardening, or destructive before editing or approving it.
- Prefer production-compatible multi-release changes: expand first, backfill idempotently, switch application reads/writes, then contract later.
- Do not combine field/table drops, renames, required constraint hardening, or data deletion with the first release that introduces the replacement shape.
- Limit manual edits to idempotent backfills, data-safety fixes or reviewed Payload output adjustments.
- Backfills must be safe to rerun and should use scoped predicates such as `WHERE <new_column> IS NULL` where possible.
- Destructive changes require documented backup/PITR readiness, before/after counts and a separate contract-stage PR or release.
- Never query production from CI. Default to snapshots, backup restores or read replicas for production data checks.

## Review checklist

- State whether both current and next app versions support the migrated schema.
- For renamed fields, add the new field first and keep the old field until all reads/writes have switched.
- For new required fields, add nullable/defaulted storage first, backfill, verify null counts, then enforce required constraints later.
- Prefer soft deletion or archival before hard deletion.
