# App routes

- Follow `src/AGENTS.md` for Payload authority, normalized props and UI boundaries.
- Keep route fetching, previews, redirects and page assembly in `src/app/**`. Pass reusable UI normalized props and callback ports. Keep routing, Payload and API transport out of presentation.
- Coordinate shared CMS mapping with `src/blocks/**` or `src/blocks/_shared/**` when other consumers use the same shape beyond one route.
