# Frontend components

- Use Atomic Design. Prefer parent-controlled inputs (`value/onValueChange`, `checked/onCheckedChange`). Reserve context for necessary local compound-component coordination.
- Expose mobile states for isolated previews and tests. Essential actions and navigation must work without hover. Design touch targets, spacing and text wrapping for narrow screens first. Avoid horizontal scrolling except for intentional scrolling patterns with clear touch affordances.
- Use `UiLink` with `href` for navigation and `Button` for actions, submits and disabled fallbacks. Reserve raw `<button>` for specialized controls like tabs, carousel dots, menu triggers or headless composites. Require `type="button"`, accessible semantics and real interaction.

## Styling and forms

- Tailwind CSS v4 + shadcn atoms (`src/components/atoms`).
- Keep component variants in code (CVA), not semantic global CSS classes.
- Avoid inline styles unless no other option exists.
- Use design tokens and utility composition before arbitrary values.
- Use `Heading` for headings. Never add raw `h1`-`h6` in feature UI.
- Prefer server fetching in App Router unless client reactivity is necessary. Validate business rules in Payload hooks/access logic.
- Public forms must suppress browser validation bubbles via `PublicFormValidation` and `FieldError`. Keep native constraints (`required`, `type`, `minLength`, `pattern`). Show errors inline with `data-invalid`, `aria-invalid` and `aria-describedby`.
- Default to GSAP and ScrollTrigger. Use native CSS `position: sticky` with a top offset. Avoid scroll-jacking libraries.

## Storybook and mobile QA

- Keep stories isolated and deterministic. Follow `src/AGENTS.md` for locations, `src/stories/AGENTS.md` for story rules and `docs/frontend/story-governance.md` for metadata.
- Follow `docs/frontend/mobile-ai-playbook.md` for the responsive viewport matrix and `Confirmed` versus `Likely` evidence thresholds. Add `1280px` only when the playbook requires it. Apply its full short-height checks to sheets, drawers, sticky bars, dialogs, fixed navigation and full-height panels.
- If a shared mobile component such as header, navigation, drawer, or sticky bar can affect multiple route types, pair component-level verification with composed-route checks on at least two representative routes or content densities.
- If a route-critical mobile component such as a filter sheet, sticky CTA, full-height dialog, or overlay can create runtime risk on the composed route, pair component-level verification with composed-route checks even when the component is not shared.
- Review responsive CTA order and wrapping, sticky overlap and dialog/sheet height containment. Check image `sizes` when media layout varies across breakpoints.
- For content-dependent layouts add at least one worst-case story or fixture covering long labels, dense CMS-like content, validation errors, empty, loading or error states.
- Verify at least one full cycle for interactive mobile components, such as open/use/scroll/close, apply/clear/close or invalid-submit/error/fix/submit.
