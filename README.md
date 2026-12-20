# findmydoc portal

The findmydoc portal is a PayloadCMS‑powered platform that helps international patients discover trusted clinics and specialists.

## License

This repository is proprietary and source-available. The source code may be visible, but the project is not open source and no permission is given to use, copy, modify, publish, distribute, redistribute, sublicense, or create derivative works from any part of this repository.

All rights are reserved by findmydoc. See [LICENSE.md](./LICENSE.md) for the full license terms and [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution terms.

## Quick Start

1. Clone the repository with `git clone https://github.com/findmydoc-platform/website.git` and run `cd website`.
2. Ask the findmydoc team for access to the private GitHub Packages and the approved local development values.
   Set `NODE_AUTH_TOKEN` for dependency installation using your own classic GitHub token with only
   `read:packages`. See [private package installation](docs/engineering/transactional-email-platform-foundation.md#private-package-installation).
3. Run `cp .env.example .env` in the fresh checkout and fill `.env` with the approved development values.
   Keep the token and `.env` out of Git.
4. Run `pnpm install --frozen-lockfile`.
5. Start development with `docker compose up`, or run `docker compose run --rm postgres` and `pnpm run dev` in separate terminals.
6. Open [http://localhost:3000](http://localhost:3000).

## Environment variables

- `NEXT_PUBLIC_SUPABASE_RESET_REDIRECT` — absolute URL that Supabase uses when sending password recovery emails. Point it to the public password reset completion page (for example, `https://example.com/auth/password/reset/complete`).

## Development

- Connect to Vercel: see [Setup Docs](docs/setup.md#connect-to-vercel)
- Migrations & Schema changes: see [Setup Docs](docs/setup.md#migrations)
- Seed database: see [Setup Docs](docs/setup.md#seed) and detailed [Seeding System](docs/seeding.md)
- Deployment process: see [Deployment & Migration Runbook](docs/deployment-runbook.md)
- Local disposable DB reset: see [Local Database Reset (Test Only)](docs/database-reset.md)
- Local Development Setup: see [Setup Docs](docs/setup.md#local-development)
- UI atoms: all shadcn/ui primitives live in `src/components/atoms` and must be imported via `@/components/atoms/<component>`; run shadcn CLI commands only after confirming the alias still points to that folder in `components.json`.

### Type checking and compiler API compatibility

Run `pnpm typecheck` for route type generation and the complete project type check. `pnpm check` includes this
command alongside lint, native authorization checks, test structure checks, and generated Payload type validation.
The required CI Static Checks job also runs it when path routing omits the application build. Documentation-only
omissions retain their existing policy.

The project compiler is pinned to TypeScript 7.0.2. The type-check command calls its local CLI explicitly.
Next.js 16.4 uses the same project-local compiler CLI during `pnpm build`, with type errors blocking the build.
Production builds retain the [webpack fallback](./docs/adrs/024-adr-production-build-webpack-fallback.md).

TypeScript 7 does not provide the JavaScript compiler API used by ESLint, Storybook docgen, dependency-cruiser,
Payload MCP schema conversion, and repository source-analysis checks. `typescript-legacy` pins that API to 5.9.3.
Repository checks import this alias explicitly. The named compatibility list in `.pnpmfile.cjs` binds third-party
API consumers to a direct TypeScript 5.9.3 dependency instead of a peer resolved against the project compiler.
For ad hoc `ts-node` use, select the API explicitly with
`pnpm exec ts-node --compiler typescript-legacy`. Add a package to the list only after verifying its compiler API use.

Use the pinned pnpm version from `packageManager` and `pnpm install --frozen-lockfile` to reproduce both versions.
With pnpm 10.28.2, duplicate bins from the two packages select the higher `typescript` version, so `pnpm exec tsc
--version` reports 7.0.2. The required command and Next.js resolve the root compiler directly.

## Quality Gates

- Local lane: staged-file `pre-commit` checks plus `pre-push` dead-code checks.
- Fast lane (PR blocking): merge-critical validation, tests, and build readiness.
- Security lane: workflow and secret scanning for CI/security-relevant changes plus scheduled runs.
- Semgrep lane: blocking SAST scans for application changes in pull requests and on `main`.
- Deep lane (nightly and manual): Semgrep, dead-code, and dependency checks.

Key quality commands:

- `pnpm deadcode:check`
- `pnpm deps:graph:check` runs after lint in `pnpm check` and the required CI Static Checks job. The deep lane also runs it.
- `pnpm deps:dedupe:check`
- `pnpm deps:audit`

Hook setup:

- `pnpm install` configures `.githooks` automatically in local Git worktrees.
- `pnpm hooks:install` reapplies hook setup manually if needed.
- Stage `pnpm-lock.yaml` with `package.json` unless only the top-level `scripts` field changed. The hook compares the staged manifest with `HEAD` and rejects partially staged files before formatting.
- When you stage `pnpm-lock.yaml`, `pre-commit` runs `pnpm deps:dedupe:check`. Stage or stash any remaining manifest or lockfile changes first. Only an explicit pnpm dedupe finding triggers `pnpm dedupe --lockfile-only --ignore-scripts`. The hook stages the cleaned lockfile in the same commit. Authentication, network, and other check failures stop the commit without attempting a repair.
- `pre-push` runs `pnpm deadcode:check` on every push, including documentation-only changes. It does not inspect changed paths or remote refs first. Findings and configuration or loader errors stop the push.
- Knip analyzes the Payload config and admin importmap statically to avoid executing server and JSX modules during configuration loading.
- `pnpm deadcode:report:production` is advisory. When it reports a finding, check for operator scripts, tests, and
  stories that still use the symbol before deciding to remove it.

See [CI results and full integration](docs/testing/strategy.md#ci-results-and-full-integration) for build and Preview
routing, required checks, integration selection, and coverage reporting. Use the
[deployment runbook](docs/deployment-runbook.md) for Preview and Production operations.

## Documentation

- [Documentation Index](./docs/README.md)
- [PayloadCMS Docs](https://payloadcms.com/docs/)
- [Features & Integrations](./docs/features.md)
- [PostHog Analytics](./docs/integrations/posthog.md)
- [Authentication System](./docs/security/authentication-system.md)
- [Setup & Development](./docs/setup.md)
- [Storage Configuration](./docs/integrations/storage.md)
- [Frontend Atomic Architecture](./docs/frontend/atomic-architecture.md)
- [Animation Stack](./docs/frontend/animations.md)
- [Architecture Decision Records (ADRs)](./docs/adrs/)
