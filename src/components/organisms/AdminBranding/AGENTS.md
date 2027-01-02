# Payload admin branding

- Use `admin.components.graphics` and documented admin hooks for branding. Use `admin.components.providers` for global token changes. Avoid broad CSS overrides and selector hacks.
- Keep `admin.theme` explicit and compatible with the configured mode.
- Keep custom admin components lightweight and presentational. Avoid business logic. Prefer existing `var(--theme-*)` tokens for widgets and custom admin components.

## Validation

- Run `pnpm check` and `pnpm build` for runtime-affecting admin UI changes.
- Inspect login and dashboard Playwright screenshots in ignored artifact directories.
- For local authenticated admin checks, prefer `output/playwright/sessions/admin.local.json`. Refresh with `pnpm playwright:session:record -- --persona admin` if needed.
