# Payload collections and globals

- Use Payload config types and keep collection/global config under `src/collections/**`.
- Use Payload migrations for schema changes: `pnpm payload migrate:create <name>` then `pnpm payload migrate`.
- Keep side effects in hooks and reuse `src/access/**` without duplicating role logic. Preserve soft delete unless destructive semantics are expressly required. Update permission-matrix tests and docs for access changes.
- Prefer leaving clear wording unchanged. For first-time clinic users, give short, plain, self-contained field labels and descriptions explaining purpose and input. Omit history, implementation notes and status wording. Omit language names and codes from localized field labels. The Admin switcher shows the active content language.
- Use native `required: true` for unconditional requirements. Define conditions beside the owning collection. Align visible Admin markers, native field validation, final hook validation and focused tests. Test registries may aggregate rules without copying them.
- Before finishing new or materially changed collections/globals, use `$cache-impact-planner`. Add catalog classification even for `no-public-impact` and `public-live`.
- For public cached output, build normalized planner events in the collection hook adapter using stable old and new identities or relations. Respect `context.disableRevalidate`. Never import `next/cache` or construct cache tags in collection code.
- Keep baseline seeds idempotent and demo seeds resettable per `docs/seeding.md`. Avoid shadowing Payload REST catch-all routes unless explicitly justified and verified.
