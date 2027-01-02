# findmydoc portal

Defaults for `src/**`. Nested `AGENTS.md` overrides apply. Always spell `findmydoc` lowercase. PayloadCMS and Next.js App Router share `src/` in one app for auth, clinic network, content, geo entities and role-based access. Payload is authoritative on the server. Keep the frontend thin and presentation-oriented.

## UI boundaries

- Use Component-Driven Development (CDD) through Storybook, Component Story Format (CSF) and Hexagonal Architecture (Ports & Adapters).
- Route-level and block adapters own Payload access.
- Route-level, block, and feature-boundary adapters own application API access.
- Feature-boundary adapters live under `src/features/<feature>/**` and pass normalized props and callback ports to reusable UI.
- Reusable UI remains transport-free.

## Payload and UI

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

## Engineering

1. Use Payload-native APIs and migrations for Payload-managed data; never use direct SQL or database-adapter access, and stop for an explicit architecture decision if Payload has no suitable mechanism.
2. Keep Payload business logic and lifecycle side effects in hooks alongside the owning collection or global. Use `src/hooks/**` for shared hooks. Pass the hook's `req` to nested Local API operations so reads see uncommitted writes from the same transaction. Verify cross-collection effects with an integration test. [Payload transactions](https://payloadcms.com/docs/database/transactions)
3. Access rules must reuse helpers in `src/access/**`; avoid duplicate role logic.
4. Collections should remain minimal, indexed where needed, and documented via `admin.description`.
5. Respect soft delete (`trash: true`) patterns unless destructive behavior is explicitly required.
6. Avoid `any`; use `unknown` plus narrowing.
7. Do not hard-code secrets; only read from environment variables.
8. Keep `.secrets.baseline` synchronized with branch changes; when `detect-secrets` updates the baseline, commit it with the related change.

## Cache and revalidation

- Before finishing collection, global, public route, server-data loader, hook, sitemap, discovery or seed changes, use `$cache-impact-planner`. Record exactly one of `no-public-impact`, `public-live` or `public-cached`. Classify new collections and globals in the cache-policy catalog. Static public pages need no entry.
- For `public-cached` use existing cache classes, policy builders, canonical read tags, a planner event and owner, and focused read/write symmetry tests. Keep draft, preview, private and request-bound data live.
- Never invent cache classes, tag families, owner types or direct invalidation. Stop for unclear freshness, a new route family, remote storage or Cache Components primitives needing an ADR decision.

## Tests and seeds

- Use Vitest for unit/integration and Playwright for `tests/e2e/**` under local rules. Follow `tests/AGENTS.md` for editorial copy in every Storybook `play` assertion, including colocated stories.
- Prioritize access control, auth flows and hook behavior. Align permission-matrix tests and docs for new collections or access rules.
- Keep baseline seeds idempotent and production-safe, demo seeds resettable and non-production. Keep seed order dependency-safe and document it in `docs/seeding.md`.

## Frontend

- Use `NavigationLink` for Next.js navigation and `UiLink` for styled links. Keep route prefetching off by default.
- Add an entry to `src/components/molecules/Link/prefetchApprovals.ts` only with explicit user approval for a named use case and its exact relative URL. Pass the approved key only to the link covered by that approval.
- Route prefetching belongs in this link policy. Use native forms for form navigation. Preserve the import and router-call lint restrictions when adding an exception.
- Prefer RSC by default; use client components only at interaction leaves.
- Use Tailwind + shadcn atoms in `src/components/atoms`.
- Component stories must live beside the source they document under `src/**`.
- Shared fixtures, Storybook helpers, shared assets, global MDX guidance, and explicitly story-only prototypes remain under `src/stories/**`.
- Story-only prototypes must live under a `prototypes/` directory so the exception is machine-checkable.
- Follow `docs/frontend/story-governance.md` for story metadata and `docs/frontend/mobile-ai-playbook.md` for viewport matrix, interactions, runtime evidence and QA notes.

## Domain Routing

- UI components: `src/components/AGENTS.md`
- Frontend routes and UI assembly: `src/app/(frontend)/AGENTS.md`
- UI and Payload boundary adapters: `src/blocks/AGENTS.md` and `src/app/AGENTS.md`
- Application API feature-boundary adapters: `src/features/<feature>/**`
- Payload/API/hooks/seeds: `src/collections/AGENTS.md`, `src/hooks/AGENTS.md`, `src/endpoints/seed/AGENTS.md`, `src/app/api/AGENTS.md`
- Payload admin UI design: `src/app/(payload)/AGENTS.md`, `src/components/organisms/AdminBranding/AGENTS.md`, `src/components/organisms/DeveloperDashboard/AGENTS.md`, `src/dashboard/adminDashboard/AGENTS.md`
- Storybook and UI test fixtures: `src/stories/AGENTS.md`
- Repository-level quality constraints: `AGENTS.md`
