# Payload Migration Rules

## Critical Rules

- Run `pnpm migration:create <name>` only after the schema change is complete.
- Usually add at most one new migration per PR. If multiple migrations are needed, explain why in the PR.
- Classify every migration as additive, backfill, constraint-hardening, or destructive before editing or approving it.
- Check [public cache compatibility](../../docs/engineering/cache-revalidation-runtime.md#schema-changes-and-cache-compatibility) separately. Invalidating entries or changing a cache namespace leaves stored records untouched. Migrate or backfill incompatible records, or handle old and missing values safely when reading them.
- Prefer production-compatible multi-release changes: expand first, backfill idempotently, switch application reads/writes, then contract later.
- Do not combine field/table drops, renames, required constraint hardening, or data deletion with the first release that introduces the replacement shape.
- If the migration needs a backfill or a manual security or data-safety fix, ask the user for approval before proceeding.
- Limit manual edits to idempotent backfills, data-safety fixes or reviewed Payload output adjustments.
- Backfills must be safe to rerun and should use scoped predicates such as `WHERE <new_column> IS NULL` where possible.
- Destructive changes require documented backup/PITR readiness, before/after counts and a separate contract-stage PR or release.
- Never query production from CI. Default to snapshots, backup restores or read replicas for production data checks.

## Review checklist

- State whether both current and next app versions support the migrated schema.
- For renamed fields, add the new field first and keep the old field until all reads/writes have switched.
- For new required fields, add nullable/defaulted storage first, backfill, verify null counts, then enforce required constraints later.
- Prefer soft deletion or archival before hard deletion.
