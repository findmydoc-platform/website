# Tests

- Keep tests under `tests/**`. Use Vitest except for Playwright under `tests/e2e/**` and its `AGENTS.md`.
- Reserve `tests/unit/**` for product runtime code and configuration, `tests/tooling/**` for delivery, repo automation, E2E support and developer tools, and `tests/data-integrity/**` for seed fixtures, static data contracts and repo data consistency. Exclude tooling and data-integrity tests from app unit coverage.
- Prefer existing helpers (`mockUsers`, `createMockReq`) for auth/access scenarios.
- Use table-driven tests for role matrices and explicit shape assertions for scoped filters.
- Stub only the dependency surface needed by the test.
- Avoid testing Payload internals or generated types.
- Do not test TypeScript interfaces, JavaScript language facts, local validators, local fixtures, or test-only helpers unless the helper is complex shared tooling with its own failure risk.
- Side-code tests are valid when the code makes decisions such as release versioning, PR gates, path relevance, deployment/session/database harness behavior, or data integrity rules.
- Every new test should be able to name the production, delivery, or data change that would make it fail.
- Select focused local tests via [manual Test Impact Analysis](../docs/testing/strategy.md#testing-method-vocabulary). Follow remaining validation and CI rules.

## Quality

- Prefer behavior contracts over implementation mirrors. Remove tests that only repeat constants, classes, or markup fragments; retain explicit technical configuration and data contracts where the values determine behavior.
- For AI-generated tests, reject green tests that define their own subject under test, assert values assigned in the test body, or verify mocked child props without a product-facing behavior.
- Delete obsolete tests with removed behavior. Never replace them with absence-only tests. Cover surviving behavior and explicit acceptance criteria.
- Run `pnpm tests:sense-check` after adding or moving tests. Hard failures indicate structural problems. Warnings require reviewer judgment.

## Editorial copy

- Never assert production editorial wording, including headings, descriptions, marketing, consent, disclaimers or translations. This includes strings, fragments, keywords, regexes, snapshots, hashes, duplicate catalogs, imported production constants and mocks that return only the expected value, even in fixtures, data-integrity tests or Storybook.
- Use test-owned text for rendering, normalization, metadata propagation and locale selection/fallback. Check fixed copy through structure, accessibility, links or interactions without prescribing wording.
- Exact text is valid for test-owned inputs, machine-readable contracts and frozen historical data controlling migrations. Accessible names may select real interactions. Never assert unrelated default prose.
- Before finishing, identify the behavior each changed test protects and delete copy-only assertions.
