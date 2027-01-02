# Frontend routes

## Styling and forms

- Tailwind CSS v4 + shadcn atoms (`src/components/atoms`).
- Keep component variants in code (CVA), not semantic global CSS classes.
- Avoid inline styles unless no other option exists.
- Use design tokens and utility composition before arbitrary values.
- Use `Heading` for headings. Never add raw `h1`-`h6` in feature UI.
- Prefer server fetching in App Router unless client reactivity is necessary. Validate business rules in Payload hooks/access logic.
- Public forms must suppress browser validation bubbles via `PublicFormValidation` and `FieldError`. Keep native constraints. Show errors inline with `data-invalid`, `aria-invalid` and `aria-describedby`.
- Default to GSAP and ScrollTrigger. Use native CSS `position: sticky` with a top offset. Avoid scroll-jacking libraries.
- Public canvases, shared chrome and structural bands require `site-canvas`, `site-chrome`, `site-section` and `site-divider` tokens. Reserve `bg-white`, `bg-muted/*` and local divider colors for cards, panels, media overlays and intentionally contrasting content sections.

## Data and verification

- Record one cache-impact decision in the plan or PR for each new or materially changed public page, route or server-data loader. Static pages need no catalog entry. Use existing policy and planner for public cached output.
- Keep draft, preview, private, cookie-bound, auth-bound and request-bound reads live. Direct revalidation, Cache Components primitives and new cache semantics require an ADR decision.
- For local authenticated `src/app/(frontend)/admin/**` checks prefer `output/playwright/sessions/admin.local.json`. If Temporary Landing Mode blocks local public verification, disable PostHog `temporary-landing-mode` on the local host before treating proxy `404` responses as route evidence. Report flag state in QA.

## Mobile QA

- Keep stories isolated and deterministic. Follow `docs/frontend/mobile-ai-playbook.md` for mobile states, the viewport matrix and responsive QA notes. Add `1280px` only when the playbook requires it.
- Verify the composed route directly. Use Playwright or equivalent runtime evidence for sticky overlap, drawers, sheets, filters, forms, scroll containment and other runtime risks. Screenshots and route stories only support these checks or verify static layouts.
- Check touch reach and scroll containment on small screens for sticky headers, drawers, accordions, carousels, filter bars and modal heights.
- Apply playbook short-height checks to sticky CTAs/bars, fixed navigation, drawers, sheets, dialogs and full-height panels. Name verified reduced-height states. Report exact interaction cycles per viewport, such as opening, using, scrolling and closing navigation or submitting, correcting and resubmitting forms.
- Sample at least two representative routes or content densities for mobile UI shared across route types. For content-dependent layouts verify at least one worst case such as long labels, dense CMS, empty, loading or error states.
- For image-heavy routes check image sizing and `sizes` on the composed route at mobile widths.
