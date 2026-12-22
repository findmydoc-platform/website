# Payload developer dashboard

- Keep custom admin components lightweight and presentational. Avoid business logic. Prefer existing `var(--theme-*)` tokens for widgets and custom admin components.
- Widgets and subcomponents must tolerate default Payload spacing, typography and elevations. Styling should use Payload admin theme variables (`--theme-*`).
- New widget controls should be typed and normalized at component boundaries.

## Validation

- Run `pnpm check` and `pnpm build` for runtime-affecting admin UI changes.
- Inspect login and dashboard Playwright screenshots in ignored artifact directories.
- For local authenticated admin checks, prefer `output/playwright/sessions/admin.local.json`. Refresh with `pnpm playwright:session:record -- --persona admin` if needed.
