# Payload Admin

- Never edit generated `src/app/(payload)/admin/**` files. Use `admin.components.graphics` and documented admin hooks for branding. Use `admin.components.providers` for global token changes. Avoid broad CSS and selector hacks.
- Keep `admin.theme` explicit and compatible with the configured mode. Keep custom admin components light and presentational. Avoid business logic. Prefer `var(--theme-*)` tokens for them and widgets.
- For admin-triggered, user-actionable failures (validation, business rules), throw public Payload errors (`APIError` / `ValidationError`) with clear messages so notifications show actionable text instead of generic failures.

## Widgets

- Dashboard widgets and their subcomponents must remain resilient with default Payload spacing, typography, and elevations.
- Widget styling should continue to rely on Payload admin theme variables (`--theme-*`) to avoid regressions when tokens evolve.
- New widget controls should be typed and normalized at component boundaries.

## Validation

- Run `pnpm check` and `pnpm build` for runtime-affecting admin UI changes. Inspect login and dashboard Playwright screenshots in ignored artifacts. Prefer `output/playwright/sessions/admin.local.json` locally behind login. If missing or stale, rerun `pnpm playwright:session:record -- --persona admin` before capture.
