# Storybook

- Follow `src/AGENTS.md`. Colocate component stories with their source under `src/**`. Reserve `src/stories/**` for shared fixtures, Storybook helpers, shared assets, global MDX and explicit story-only prototypes under `prototypes/`.
- Follow `docs/frontend/story-governance.md`. Identify the Atomic Design layer in metadata. Include `tags: ['autodocs']`, add short descriptions when helpful and reserve MDX for cross-cutting guidance.

## Isolation

- Use story props or decorators for explicit local injection. Never depend on live app state or real APIs. Stories must have no navigation or other external side effects.
- Import test helpers from `storybook/test`. Stories must never import `@storybook/test` or `vitest`, or call `vi.mock` or `sb.mock`. Limit Vitest mocks to Vitest setup and test files.
- Centralize Storybook module mocks via exact Vite aliases in `.storybook/main.ts` targeting root `__mocks__/` files. Keep stories compatible with Vitest Storybook runs and related tests green.
- Do not hotlink arbitrary external images.
- Prefer committed assets in `src/stories/assets/`. You may generate preview images with AI for Storybook use only. Resize and compress each asset for its largest preview. Prefer WebP for photos.
- Import Storybook image assets only through `src/stories/fixtures/assets.ts`; stories and fixtures should use the semantic exports from that catalog.
- `https://placehold.co` is acceptable for lightweight placeholders when committed assets add no value.

## Interactions

- Test existing component behavior via `play` assertions for key interactions and transitions. Cover at least one full cycle for interactive mobile patterns.
- Follow `docs/frontend/mobile-ai-playbook.md` for mobile matrix, short heights and `Confirmed` versus `Likely` thresholds. Confirm route runtime risks on composed routes. Stories provide supporting evidence only.
