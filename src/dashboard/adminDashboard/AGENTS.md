# Payload admin dashboard widgets

- Widgets and subcomponents must tolerate default Payload spacing, typography and elevations. Styling should use Payload admin theme variables (`--theme-*`).
- New widget controls should be typed and normalized at component boundaries.
- Widgets under `src/dashboard/adminDashboard/**` may own client state and application API adapters. Pass stable view models and callback ports to reusable admin views under `src/components/**`.
- Keep reusable admin views lightweight and presentational. Avoid business logic.

## Validation

- Run `pnpm check` and `pnpm build` for runtime-affecting admin UI changes.
- Inspect login and dashboard Playwright screenshots in ignored artifact directories.
- For local authenticated admin checks, prefer `output/playwright/sessions/admin.local.json`. Refresh with `pnpm playwright:session:record -- --persona admin` if needed.
