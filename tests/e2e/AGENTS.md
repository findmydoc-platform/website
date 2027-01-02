# Playwright E2E

- Use Playwright for `tests/e2e/**`.
- Test real user flows and visible outcomes, not Payload internals.
- Prefer selectors based on role, label, and visible text; use structural locators only when the accessible surface is insufficient.
- Reuse shared setup and `storageState`; do not repeat login in every test unless login itself is the subject.
- Keep artifacts under `output/playwright/**`.
- Keep smoke coverage small, deterministic, and serial by default.
- The standard admin smoke lane expects an existing Supabase test admin via `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD`; do not provision or delete auth users from Playwright tests.
- If a test needs seeded domain data, create it explicitly and clean it up through the shared DB harness or test teardown.

## Admin journeys

Changes to `tests/e2e/helpers/adminJourneys/**`, `tests/e2e/helpers/adminFixtures.ts`, `tests/e2e/helpers/adminSession.ts`, `tests/e2e/helpers/adminUI.ts`, `tests/e2e/setup/**`, `scripts/playwright-session*.ts` or `scripts/playwright-journey-capture.ts` require the smallest local Playwright run proving consumer behavior.

- Use `pnpm tests:e2e:smoke:admin` for platform-admin auth, reachability or small CRUD journeys.
- Use `pnpm tests:e2e:regression:admin` for shared steps, admin session, fixture provisioning or long dependent admin chains.
- Run `pnpm playwright:journey:capture -- --journey <id> --persona admin` for checkpoint metadata, guide capture or screenshot sequencing.
- If smoke and regression are affected, run both and report journey IDs or specs at handoff.
