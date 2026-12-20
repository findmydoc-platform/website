## findmydoc-portal — Engineering Defaults

Primary product and brand name: `findmydoc` (lowercase).

This guide defines shared defaults for `src/**`. Nested `AGENTS.md` files override details for their domain.

### Architecture Snapshot

- Single app: PayloadCMS + Next.js App Router, shared `src/`.
- Server truth lives in Payload; frontend should stay thin and presentation-oriented.
- Core domains: auth, clinic network, content, geo entities, and role-based access.

### Frontend Method Anchors

- Use Component-Driven Development (CDD) through Storybook.
- Use Component Story Format (CSF).
- Use Hexagonal Architecture (Ports & Adapters).
- Route-level and block adapters own Payload access.
- Route-level, block, and feature-boundary adapters own application API access.
- Feature-boundary adapters live under `src/features/<feature>/**` and pass normalized props and callback ports to reusable UI.
- Reusable UI remains transport-free.

### Payload and UI Boundary

- Payload is the source of truth for CMS-backed data across `src/**`.
- Presentational UI under `src/components/**` must stay Payload-free and must not import `@/payload-types`.
- Atoms and molecules are presentation-only. Reusable UI owns no business logic, data fetching, route access, or transport.
- Keep molecules router-agnostic and pass navigation callbacks as props. `NavigationLink` is the shared Next.js link adapter used by `UiLink`.
- Normalize Payload unions such as links, media, and relations in adapter layers before passing props into reusable UI.
- Shared UI contracts: links use `{ href: string; label?: string | null; newTab?: boolean }`; rich text uses `ReactNode`; media uses `{ src?: string; width?: number; height?: number; alt?: string }`.
- Across the Server–Client boundary, pass serializable data or Server Actions. Create browser callback ports in the owning client adapter at the interaction leaf; reusable UI remains transport-free.
- Prefer native HTML semantics when they provide the required behavior; use ARIA to supplement, not replace, native semantics.
- Reusable styling and variants belong in `src/components/**`; Payload-aware mapping belongs in `src/blocks/**` or route-level adapters; shared CMS adapters belong in `src/blocks/_shared/**`.
- Compute CMS-derived routes in adapters, not presentational components.
- If a component needs Payload imports, move the mapping to an adapter and pass normalized props into the UI layer.

### Global Engineering Rules (Critical First)

1. Use Payload-native APIs and migrations for Payload-managed data; never use direct SQL or database-adapter access, and stop for an explicit architecture decision if Payload has no suitable mechanism.
2. Keep Payload business logic and lifecycle side effects in hooks alongside the owning collection or global. Use `src/hooks/**` for shared hooks. Pass the hook's `req` to nested Local API operations so reads see uncommitted writes from the same transaction. Verify cross-collection effects with an integration test. [Payload transactions](https://payloadcms.com/docs/database/transactions)
3. Access rules must reuse helpers in `src/access/**`; avoid duplicate role logic.
4. Collections should remain minimal, indexed where needed, and documented via `admin.description`.
5. Respect soft delete (`trash: true`) patterns unless destructive behavior is explicitly required.
6. Avoid `any`; use `unknown` plus narrowing.
7. Do not hard-code secrets; only read from environment variables.
8. Keep `.secrets.baseline` synchronized with branch changes; when `detect-secrets` updates the baseline, commit it with the related change.

### Cache And Revalidation Boundary

- Before finalizing a change to a collection, global, public route, server-data loader, hook, sitemap, discovery flow, or seed flow, use `$cache-impact-planner`.
- Record exactly one decision: `no-public-impact`, `public-live`, or `public-cached`. New collections and globals require a cache-policy catalog classification; static public pages do not.
- `public-cached` work uses existing cache classes, policy builders, canonical read tags, a planner event and owner, and focused read/write-symmetry tests. Draft, preview, private, and request-bound data stays live.
- Do not invent cache classes, tag families, owner types, or direct invalidation. Stop for unclear freshness, a new route family, remote storage, or Cache Components primitives that need an ADR decision.

### Testing Expectations

- Use Vitest for unit and integration coverage; use Playwright for `tests/e2e/**` under the local E2E instructions.
- For every Storybook `play` assertion, follow the editorial-copy contract in `tests/AGENTS.md`, including colocated component stories.
- Prioritize access control, auth flows, and hook behavior.
- When introducing a new collection/access rule, align permission-matrix tests and docs.

### Seeding and Data Workflow

- Baseline seeds are idempotent and production-safe.
- Demo seeds are resettable and non-production.
- Keep seed ordering dependency-safe and documented in `docs/seeding.md`.

### Frontend Baseline

- Use `NavigationLink` for Next.js navigation and `UiLink` for styled links. Keep route prefetching off by default.
- Add an entry to `src/components/molecules/Link/prefetchApprovals.ts` only with explicit user approval for a named use case and its exact relative URL. Pass the approved key only to the link covered by that approval.
- Route prefetching belongs in this link policy. Use native forms for form navigation. Preserve the import and router-call lint restrictions when adding an exception.
- Prefer RSC by default; use client components only at interaction leaves.
- Use Tailwind + shadcn atoms in `src/components/atoms`.
- Component stories must live beside the source they document under `src/**`.
- Shared fixtures, Storybook helpers, shared assets, global MDX guidance, and explicitly story-only prototypes remain under `src/stories/**`.
- Story-only prototypes must live under a `prototypes/` directory so the exception is machine-checkable.
- Story metadata must comply with `docs/frontend/story-governance.md`.
- Use `docs/frontend/mobile-ai-playbook.md` for the canonical viewport matrix, interaction checks, runtime evidence, and QA note.

### Domain Routing

- UI components: `src/components/AGENTS.md`
- Frontend routes and UI assembly: `src/app/(frontend)/AGENTS.md`
- UI and Payload boundary adapters: `src/blocks/AGENTS.md` and `src/app/AGENTS.md`
- Application API feature-boundary adapters: `src/features/<feature>/**`
- Payload/API/hooks/seeds: `src/collections/AGENTS.md`, `src/hooks/AGENTS.md`, `src/endpoints/seed/AGENTS.md`, `src/app/api/AGENTS.md`
- Payload admin UI design: `src/app/(payload)/AGENTS.md`, `src/components/organisms/AdminBranding/AGENTS.md`, `src/components/organisms/DeveloperDashboard/AGENTS.md`, `src/dashboard/adminDashboard/AGENTS.md`
- Storybook and UI test fixtures: `src/stories/AGENTS.md`
- Repository-level quality constraints: `AGENTS.md`
