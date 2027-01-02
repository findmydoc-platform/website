# PostHog

- Product code outside `src/posthog/**` must import PostHog only through `@/posthog/api` for server code or `@/posthog/client-api` for client code.
- Do not import `posthog-node`, `posthog-js`, `@/posthog/server`, `@/posthog/client`, `@/posthog/identify`, `@/posthog/telemetry`, or `@/posthog/analytics` outside this folder.
- Browser-side PostHog remains consent-controlled and may only use `@/posthog/client-api`.
- Register flags with code defaults in `POSTHOG_FLAG_REGISTRY` before use. On the server, call `evaluatePostHogFlags()` and branch on its snapshot. Pass that same snapshot to event capture. Never use `sendFeatureFlags`.
- Before implementing events, specify owner, trigger, required and optional payload, privacy note and target analysis system. Register every custom business event in `POSTHOG_EVENT_REGISTRY` before use.
- Outside this folder, never call `posthog.capture(...)` or `client.capture(...)` or use literal custom event names. Use only static lowercase `snake_case` for custom events and properties.
- Actions, dashboards and insights must use registry events exclusively. Follow [ADR 019](../../docs/adrs/019-adr-posthog-event-taxonomy-and-usage-governance.md) for taxonomy and privacy.
