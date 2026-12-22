# E2E helpers

- Prefer extending the admin journey registry and step helpers over inline admin selectors.
- Provision fixtures in helpers or setup unless the dependency itself is the UI behavior under test.
- For `adminJourneys/**` changes, update the nearest consumer spec or unit test to exercise a real journey.
- For shared admin helper changes, run targeted unit tests before the smallest required Playwright run in `tests/e2e/AGENTS.md`.
- Never expand default smoke coverage silently. Keep long dependent flows in regression unless the user explicitly requests promotion.
