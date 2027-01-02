# Testing Strategy

This page explains what we expect from the test suite and how it mirrors the permission matrix driven architecture.

## Guiding Principles

- **Protect access control first.** Every change to `src/access` or collection `access` functions must stay in lockstep with the metadata in `src/security/permission-matrix.config.ts` and the generated JSON snapshots.
- **Exercise business hooks.** Hooks encapsulate side effects and validation, so unit suites track their behaviour across happy paths and failure paths.
- **Lean on integration for workflows.** Use the fixtures in `tests/fixtures` to cover cross-collection flows that involve Payload and Supabase interactions.
- **Keep tests focused.** Mock Payload internals only at the edges; we do not re-test the platform, Supabase SDKs, or generated types.
- **Partial Mocking (Stubbing) over Full Implementation.** When mocking complex objects (like Payload's `user` or `req`), prefer stubbing only the properties required for the specific test case. We do not aim to preserve the full implementation behavior of external dependencies in unit tests. This reduces coupling and brittleness.

## Testing Method Vocabulary

- **Manual Test Impact Analysis.** Trace the change to affected behavior, dependencies, and test consumers. Select and explain the local regression checks that cover that impact. Follow the [required validation policy](../../AGENTS.md#execution-requirements-repository-specific) and [CI routing rules](#ci-results-and-full-integration). [ISTQB Test Analyst syllabus, section 2.2.1](https://istqb.org/?download_id=5745&sdm_process_download=1#page=27)
- **Example Mapping.** When acceptance criteria have more than one plausible interpretation, consider a time-boxed discussion to capture the rule, concrete examples, and open questions before a test commits to an interpretation. [Cucumber's Example Mapping guide](https://cucumber.io/docs/bdd/example-mapping/)
- **Testing Trophy.** Use Kent C. Dodds's heuristic to guide the test mix for the Website JavaScript application under one ownership boundary. It supports the emphasis on integration tests for workflows that cross Payload collections. The test levels and validation rules on this page govern the required checks. [Kent C. Dodds's Testing Trophy](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications)

## What To Cover

| Priority | Area | Notes |
| --- | --- | --- |
| Must | Access control (unit + permission matrix) | Aim for 100% branch coverage; validate true/false/scoped filters using the shared helpers. |
| Must | Authentication logic | Verify Supabase token handling, provisioning hooks, and error branches. |
| Must | Business hooks | Assert data transformations, validations, and side effects. |
| Should | Field-level rules & utilities | Cover complex field validation or helper utilities that gate behaviour. |
| Avoid | Payload internals, Supabase SDK, generated types, migrations | Treat these as external dependencies. |

## Test Types

- **Unit** (`tests/unit`): Fast, focused suites that mock external calls. This includes access helpers, collection configs (via the permission matrix helpers), hooks, and auth utilities.
- **Integration** (`tests/integration`): Real Payload requests against the Docker-backed Postgres instance using the fixture helpers. Use when a behaviour depends on multiple collections or Supabase interactions.
- **Setup scripts** (`tests/setup`): Global lifecycle orchestration (database, seeds, cleanup). These are executed automatically; you rarely need to touch them.
- **E2E** (`tests/e2e`): Keep this intentionally small and deterministic. Use it for true user journeys (admin login, dashboard smoke, key CRUD path), not for collection-internal contract depth.

## Collection Contract Model (Integration-first)

The Collection Contract Model is the Website's Payload integration registry and sync test. Reserve the term Contract Testing for consumer/provider interface compatibility.

We use a two-tier model for collection coverage:

- **Baseline contract (active collections):** at least one integration path that proves owner-role CRUD behavior plus one denied write path.
- **Deep contract (critical domains):** additional integration scenarios for relationship integrity, duplicate guards, and hook-driven side effects.
- A suite can intentionally be referenced by both tiers in the registry when one file contains both baseline and deep assertions for the same slug.

For the disabled before-and-after gallery collections `clinicGalleryEntries` and `clinicGalleryMedia`, both tiers reference retained storage and reset integration paths only. `tests/unit/collections/clinicGalleryDisabled.test.ts` and the permission-matrix suites cover the access lock. These registry entries do not claim active gallery CRUD or legacy validation coverage.

Registry and gate:

- Contract registry: `tests/integration/contracts/collectionContractRegistry.ts`
- Hard sync gate: `tests/integration/contracts/collectionContractCoverage.test.ts`

The gate fails when:

- a slug exists in `src/collections/**` but not in the registry
- a registry entry points to a missing integration test file
- a slug in a deep-domain group has no deep test references

## Core Integration Scope (Issue #297)

For core medical-network collections (`clinics`, `doctors`, `medical-specialties`, `accreditation`, `treatments`, `clinictreatments`, `doctortreatments`, `doctorspecialties`, `countries`, `cities`, `reviews`), integration tests should explicitly cover:

- At least one allowed CRUD path for the role that owns the operation.
- At least one denied permission path (clinic/patient/anonymous where relevant).
- Relationship integrity checks for joins and referenced IDs.
- Derived field or hook behavior where implemented (for example `doctors.fullName`, review/treatment/clinic average ratings, treatment average prices).

## When To Add Tests

- You changed a collection `access` rule → update the permission matrix config, regenerate snapshots, and adjust the matching test in `tests/unit/access-matrix`.
- You added a hook or extended an existing one → create or expand the suite under `tests/unit/hooks`.
- You introduced a new workflow that crosses collections or relies on seeds → prefer an integration test with fixtures so behaviour remains realistic.
- You added a new collection slug → add baseline integration coverage and register it in `collectionContractRegistry` in the same PR.

## Naming & Location

- Place tests inside the matching domain folder under `tests/` instead of co-locating with source files.
- Use descriptive filenames (`clinics.permission.test.ts`, `patientProvisioning.hook.test.ts`) to make intent obvious when scanning `pnpm tests --watch` output.
- Shared helpers live in `tests/unit/helpers`; if you need a new mock, add it there instead of duplicating code.

## Focused mutation testing

Run `pnpm test:mutation:check` before handing off changes to registered rules, their tests, or named dependencies. The pre-push hook checks the outgoing Git revision and reuses matching local results. Consult the [mutation testing guide](./mutation-testing.md) to register a target, investigate a result, or generate the validation row for a pull request.

## CI results and full integration

PR Validation uses native job results and complete path-filter outputs. A documentation omission is permitted only after successful classification. The workflow summary records the reason. Failed classification, invalid outputs, failed or cancelled prerequisites, unexpected skips, missing expected coverage reports, artifact transfer failures and coverage merge failures remain errors.

On pull requests, pushes to `main` and manual runs, `Build` depends only on `Path Filter`. When a build is required,
it can run alongside `Static Checks`, `Unit Tests` and `Storybook Tests`. A failure in `Static Checks` still blocks
merging even if the build succeeds. Integration tests still wait for `Static Checks`.

PR Validation and Preview use `.github/filters/validation.yml` with the pinned native `dorny/paths-filter` action and `predicate-quantifier: every`. The application build and new Preview deployment are omitted only when all changed paths belong to these classes, including mixtures:

| Class | Permitted paths |
| --- | --- |
| Test cases | `tests/**/*.test.ts`, `tests/**/*.test.tsx`, `tests/e2e/**/*.spec.ts`, `tests/e2e/**/*.spec.tsx` |
| Repository metadata | `.secrets.baseline`, `.github/ISSUE_TEMPLATE/*.yml`, `.github/ISSUE_TEMPLATE/*.yaml` |
| Documentation | Markdown under `docs/**`; root `README.md` |

Test setup, fixture, helper, support and mock directories still require builds. Test-like filenames containing setup, fixture, helper or support also require builds. Runtime code, styles, product files, public assets, dependencies, lockfiles, shared configuration, executable tooling, workflow configuration and unknown paths require builds. Deletions count, and the native action expands renames into old and new paths. Empty evidence forces conservative work. Missing or inconsistent native counts and PR discovery beyond the API's 3000-file limit fail classification. A failed classification cannot authorize an omission. Workflow summaries state approved omissions, and manual execution always requests full build and integration.

The build policy applies to PRs and triggered Main runs. Other checks retain their existing routing. Preview classification runs for every PR and Main push so workflow changes and unknown Markdown paths cannot bypass the shared policy through trigger exclusions. Vercel deployment still requires the existing trusted-source condition. These routing checks do not prove complete native discovery or measured savings; acceptance requires normal workflow evidence.

PR integration selection requires complete native `modified` status, JSON file-list and count evidence for existing `tests/integration/**/*.test.ts` cases only. The selected count must equal both the native changed-path count and the PR changed-file count. Added, deleted, renamed or mixed paths run full integration. Shared setup, fixtures, helpers, mocks, source files, dependencies, relevant configuration and unknown paths also run full integration. Known unit, tooling, data-integrity and E2E case-only changes, repository metadata and named documentation retain the explicit integration omission. Shared support paths override that omission.

The runner passes candidate file arguments only to the suite stage. Before DB preparation, native `vitest list --project integration --filesOnly --json` must discover exactly those files plus `tests/integration/contracts/collectionContractCoverage.test.ts`. Vitest uses substring filters, so extra files, missing files, invalid discovery, a missing contract or an empty request fall back to the ordinary unfiltered full suite. The workflow summary and `scope.json` record the actual mode and selected identities. No registry parser or separate change classifier participates.

Selected PR coverage uses native seed/suite blob replay with global integration thresholds disabled for that partial merge only. `coverage-integration-partial` contains explicitly incomplete coverage and `scope.json`. Combined Coverage labels partial integration evidence and makes no full-suite compliance assertion. Full integration keeps `coverage-integration`, the native merged coverage report and unchanged thresholds. Test failures, missing expected reports, failed artifact transfer and merge failures remain errors in either mode.

Main full integration follows validation relevance independently of the application build. Integration-test changes can
therefore run the full suite when CI omits the build. Manual workflow dispatch runs the full build and integration suite.

Full CI integration runs two native Vitest shards on isolated runners. Each runner prepares a baseline and restores a
separate database copy per test file. Both seed executions count as runner work. The collector verifies that every expected file appears once, every case passes, and every report comes from the same source revision. Native blob replay combines both suites with one seed report so the shared preparation test is counted once, then
checks 50% coverage for statements, branches, functions and lines before publishing `coverage-integration`. The selected
PR path uses a single runner with the same fixture and cleanup rules. Teardown stops managed test services and preserves
matching database templates and S3Mock state. A teardown failure fails the execution.

`Integration Tests` and `Combined Coverage` remain optional merge checks. Combined Coverage reports the available sources
and any permitted absences. The required checks are `lint pr title`, `Static Checks`, `Unit Tests`, `Storybook Tests`,
`Build`, `Dependency Review`, and `db-quality-gate`. The [PR validation workflow](../../.github/workflows/deploy.yml) owns job behavior,
[the Preview workflow](../../.github/workflows/deploy-preview.yml) owns Preview delivery, and
[DB Quality](../../.github/workflows/db-quality.yml) owns the database migration gate.

### Normal-CI evidence and acceptance

The CI optimization archive records the accepted comparisons and their limits. Six normal PR/Main pairs measured
shorter complete validation and lower runner work for the sampled test and metadata changes. In two full-integration
pairs, elapsed windows fell from 43:03 to 26:27 in total, with 1.3% more observed runner work and the same cases and
coverage. These results apply to the measured changes and runner configuration.
[CI optimization archive](https://github.com/findmydoc-platform/management/issues/407) ·
[Test and metadata acceptance](https://github.com/findmydoc-platform/website/issues/2079) ·
[Full integration measurement protocol](https://github.com/findmydoc-platform/website/blob/e2eb40a310bb967789666c7f00b7695226601b7a/docs/engineering/full-integration-parallel-validation.md#measurement-protocol) ·
[Full integration comparisons](https://github.com/findmydoc-platform/website/pull/2126)

## Cross-References

- [Access Control](./access-control.md) explains how metadata drives the permission matrix suites.
- [Patterns & Utilities](./patterns.md) lists the reusable mocks, fixtures, and cleanup helpers.
- [Setup](./setup.md) details the environment and commands.

Deterministic contract coverage and the hard sync gate are part of the default test model.

DB reset uses template-clone restores through the shared harness, with `empty` templates for integration and `baseline` templates for Playwright E2E.

Template rebuilds are driven per template kind. Integration only depends on the `empty` template fingerprint, while Playwright E2E depends on both `empty` and `baseline`.

## Architecture Overview

Below is a compact diagram showing how our test suites interact with Payload, the permission matrix, fixtures, and infrastructure. It focuses on the software architecture (what talks to what) rather than on the documentation flow.

```mermaid
flowchart TB
	Dev[Developer runs tests] --> Vitest[Vitest runner]
	Vitest --> Unit[Unit suites]
	Vitest --> Integration[Integration suites]

	Unit --> MatrixHelpers[Access-matrix helpers]
	MatrixConfig[src/security/permission-matrix.config.ts\nderived JSON] --> MatrixHelpers
	MatrixHelpers --> AccessTests[Collection permission tests]

	Integration --> Fixtures[Fixtures & seed helpers]
	Fixtures --> Payload[Payload local API]
	Payload --> Postgres[Docker Postgres]
	Payload --> Supabase[Supabase mocks/stubs]

	Unit --> Reports[Coverage & matrix:verify]
	Integration --> Reports

	classDef infra fill:#f8f9fa,stroke:#cbd5e1
	class Payload,Postgres,Supabase infra
```
