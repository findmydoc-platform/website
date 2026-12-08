# ADR: Website runtime delivery of Product UI Copy

## Status

| Name | Content |
| --- | --- |
| Author | Sebastian Schuetze |
| Version | 1.0 |
| Date | 08.12.2026 |
| Status | accepted |

## Context

[ADR 041](./041-adr-shared-ui-copy-source-and-fallback.md) adopts an exact-version package for Website Copy. At source revision [`b357bd6970`](https://github.com/findmydoc-platform/website/tree/b357bd697085d3521f573e189dc5787d5c4f80b8), the [request configuration](../../src/i18n/request.ts) loads the packaged German and English messages. Some Website adapters also import the package directly. A Copy change reaches the Website through a package update and deployment. Authors cannot check a saved draft in the running Website, and team review cannot revisit a fixed revision there.

This decision supersedes ADR 041's Website delivery and adoption decision. Its canonical repository, ARB, exporter, `next-intl`, German-source fallback, ICU formatting, reusable UI boundaries, and package publication decisions remain in force. The package contract for other consumers, including Clinic Dashboard, remains unchanged. [ADR 039](./039-adr-canonical-arb-ui-copy-catalogs.md) continues to govern canonical ARB catalogs and metadata. [ADR 023](./023-adr-public-website-cache-and-revalidation-strategy.md) governs public cache policy.

## Considerations

- Retaining pinned package delivery keeps the deployed version explicit, but every compatible wording change needs a Website deployment. Runtime delivery keeps versions explicit through commit identity and adds activation and cache ownership.
- A single mutable preview would reflect current edits but would not reproduce a review. The personal preview follows prepared saves; team review fixes a commit.
- Reusing Payload Draft Mode for Copy preview could expose unpublished CMS content. Separate authorization and published Payload reads let reviewers assess wording in public content.
- Caching rendered data without its Copy dependency can retain an earlier version. Caching immutable catalogs by commit and locale and formatting after published data reads preserves the existing CMS cache boundary.

## Decision

### Selection and formatting

The Website owns one server-side Copy loader at the `next-intl` request boundary. On the first Copy read of a server render it resolves one authorized catalog commit, independent of locale. Request configuration, explicit locale lookups, metadata, pages, shared layout regions, and migrated feature adapters use that selection. Every locale lookup within that render uses the same commit. The server sends finished wording or only the messages needed by interactive components. When a visible view changes revision, page content and shared layout wording change coherently, including client navigation.

The loader selects the latest successfully prepared commit of the author's draft for personal preview, the fixed prepared review commit for team review, and the active production commit for ordinary requests. Adapters that import the package directly move to this boundary as their areas join the rollout. Payload continues to own menu configuration, order, and CMS-owned labels. Catalog-owned labels for recognized targets come from the selected Copy. Website features own the usage and preview-state mapping for their keys and localized routes, including multiple placements of a shared key.

The ui-copy editor and trusted CI prepare immutable JSON per commit and locale with the shared exporter. German source messages remain required. Missing generic English messages use the prepared German fallback while ICU values use the requested locale. The Website reads artifacts server-side from a private S3-compatible bucket. Browsers and unauthorized callers cannot read or write catalog objects directly. The editor may write draft artifacts; trusted CI has separate review-artifact write access. Retention covers referenced drafts, review candidates, the active version, and approved rollback versions. Cleanup removes only unreferenced artifacts after a grace period.

### Preview authorization and Payload publication

Personal preview binds the signed-in author and active session to that author's draft. The Website checks the session, binding, and lifetime on every preview render. A successfully prepared autosave signals the open preview to refresh; the refresh itself grants no access. Ended or expired sessions and other users receive an explicit access or expiry notice without draft wording.

Team review opens the exact prepared PR commit in a full navigable Website. On every render, the Website requires a signed-in Platform staff member with the content manager or admin role. The link identifies the commit and is not an authorization credential. A later PR head requires renewed review; the earlier review remains fixed to its original commit. Unauthorized callers receive a preview error without the review wording.

Both Copy previews use published Payload content, even if Payload Draft Mode is active in the same browser. They may reuse existing published Payload data caches, but authorization, preview selection, and preview responses are request-bound and never enter persistent public caches. Reuse Payload Live Preview's route-refresh interaction, not its draft-content authorization. No new Payload collection or persistent CMS data model is required.

### Activation and rollback

After review and merge, an authorized operator runs a trusted ui-copy GitHub Actions workflow. The workflow verifies review and merge provenance, that the merged candidate matches the accepted review, and that keys and ICU placeholders are compatible with the running Website build. It changes the active reference to the exact retained files reviewed; it does not rebuild them. A failed check leaves the active reference unchanged. Rollback uses the same authorization and compatibility checks to select an earlier approved, retained commit. Compatible text-only activation does not require a Website deployment. Application code and compatibility changes continue through the joint platform release.

## Public cache contract

The classification is `public-cached`. The table records the source baseline and the required runtime contract. It does not claim the new loader or activation event already exists.

| Output or dependency | Source baseline and identifiers | Required ownership and invalidation |
| --- | --- | --- |
| Prepared approved catalog | One immutable artifact per Git commit and locale. These are new runtime cache dimensions, independent of the package version. | Website caches approved artifacts by commit and locale. Changing the active reference selects a different key; immutable old artifacts do not need eviction for freshness. Draft and review authorization and responses stay request-bound. |
| Clinic Detail public server data | [`getClinicDetailServerData`](../../src/utilities/clinicDetail/serverData/getClinicDetailServerData.ts) caches `clinic-detail-server-data-v7` by clinic ID, slug, and locale. Tags include `surface:clinic-detail`, `surface:clinic-detail:<id>`, clinic entity and slug tags, and related collection tags. The cached mapping formats a catalog-derived media alt text. Its identity lookup has a separate slug key and tags. | Website moves Copy formatting after the public data-cache read. The existing clinic and related-content hooks continue to own pure Payload data and its tags. Activation must refresh any saved rendered output containing the formatted result, without flushing the pure data caches. |
| Listing Comparison public server data | [`getListingComparisonServerData`](../../src/utilities/listingComparison/serverData/getListingComparisonServerData.ts) caches `listing-comparison-server-data` by locale and normalized filter, pagination, sorting, and price state. Its tags include `surface:listing-comparison`, collection tags, and `surface:sitemap:pages`. The cached result formats the Home and Clinics breadcrumb labels. A separate facet cache holds taxonomy data. | Website moves Copy formatting after the data-cache read. Existing collection hooks retain ownership of published data and facet invalidation. Do not invalidate the query-state matrix or pure data tags solely for Copy activation. |
| Shared chrome and public routes | [`publicChrome`](../../src/features/uiCopy/publicChrome.ts) supplies catalog-owned navigation and footer labels. Header and Footer globals have `global:header`, `global:footer`, and `surface:public-chrome` policy dependencies. [`getCachedGlobal`](../../src/utilities/getGlobals.ts) caches Payload globals by namespace, slug, depth, and optional locale. Those global tags belong to CMS data, not a catalog revision. | Website owns Copy-dependent rendered output across the routes using chrome, including both localized route families. Keep global data caches and their hook ownership. Invalidate saved Copy-bearing output only where the deployed rendering/cache behavior persists it. |
| Pages and metadata | The German and English About and clinic-partner routes declare a 600-second revalidation interval. Clinic Detail and Listing Comparison route wrappers are force-dynamic. The [root layout](../../src/app/%28frontend%29/layout.tsx) reads request headers, cookies, and Draft Mode. Auth preview and reset requests are request-bound. A route interval alone does not establish that its complete output is cached. | Website owners inventory the actual Copy-bearing route, metadata, and shared-layout outputs as each area migrates. Cover `/about`, `/en/about`, `/partners/clinics`, `/en/partners/clinics`, `/clinics/[slug]`, `/en/clinics/[slug]`, `/listing-comparison`, and `/en/listing-comparison`, plus the consuming localized routes of shared chrome. The pilot `/auth/password/reset` renders per request and needs no persistent preview response invalidation. Include a bounded path or layout dependency only if output is actually persisted. |

A successful production activation or rollback is the invalidation trigger. The trusted activation workflow owns the reference change and initiates a Website-owned revalidation event after that change. The Website owner extends the [cache policy](../../src/utilities/cachePolicy/index.ts) and existing [planner](../../src/utilities/cacheRevalidation/planner.ts) with the observed Copy-dependent output identifiers and uses the existing [executor](../../src/utilities/cacheRevalidation/executor.ts). The executor invalidates planned tags before paths and reports failures. The activation integration must observe and handle those failures instead of treating a best-effort execution as proof of freshness.

The Website activation adapter is a new invalidation owner. It uses `shared-public` for shared Copy output and preserves the existing `critical-public` or `aggregated-public` policy for the affected route. The existing planner has no Copy activation event or Copy-specific read tag at this source revision. For a migrated persistent data read that contains Copy and cannot be separated from it, register the surface ID `product-ui-copy` and attach the canonical `surface:product-ui-copy` tag to that read through the policy builder. The activation event plans the same tag. Do not attach this tag to pure Payload data or pretend existing CMS collection or global tags identify Copy-only output. Plan concrete localized route or layout invalidation for persisted output that cannot be covered by such a read tag. Confirm the bounded output dependencies and framework behavior before wiring the event. The normalized event identifies the previous and newly active commits and the Website-owned affected output surfaces. Its plan deduplicates the Copy read tag and the bounded localized route or layout paths; it must not enumerate filter or pagination query combinations. Sitemap and discovery outputs receive no Copy invalidation unless their actual output depends on Copy. Personal preview refresh never triggers public invalidation. Pure published Payload caches retain their existing owners and do not need a refresh for a Copy-only activation.

Focused planner and executor checks must verify activation and rollback events, old and new commit identities, matching Copy read tags, bounded paths, deduplication, and reported failures. Loader and route checks must exercise warmed output, both preview access boundaries, published Payload reads with Draft Mode, and preservation of pure Payload cache entries. A new cache class or tag family, additional route family, remote cache, Cache Components, or different invalidation semantics requires a further architecture decision.

## Rollout and consequences

The first integration runs in Website Preview for `auth.passwordRecovery.request.submit` on the German `/auth/password/reset` form. Verify two prepared autosaves in the same open personal preview, an unchanged ordinary request, fixed team review, and matching server-rendered and hydrated text. On a separate Payload page, verify published-only content in both Copy previews even with Payload Draft Mode enabled. Check denied and expired access.

Before broader production rollout, verify warmed public output after activation and rollback, preserve the published Payload data boundary, and compare server response time and transferred bytes against package delivery with warm caches and after switching commits. Keep one prepared file per locale unless measurements justify splitting it. Verify the running Website has a compatible approved catalog before activation. Migrating shared chrome and other adapters requires corresponding usage mapping and cache dependency verification.

The decision enables compatible reviewed wording to change without a Website deployment and makes review reproducible. It adds server-side catalog availability, authorization, compatibility, retention, and invalidation obligations. The approved design does not itself implement or deploy those capabilities.

## References

- [Engineering specification](https://github.com/findmydoc-platform/website/issues/2531)
- [Preview, storage, activation, and cache decision](https://github.com/findmydoc-platform/website/issues/2363#issuecomment-7466737046)
- [Editor workflow decision](https://github.com/findmydoc-platform/website/issues/2517#issuecomment-7484556218)
- [Website and Payload integration decision](https://github.com/findmydoc-platform/website/issues/2530#issuecomment-7493181976)
- [Cache revalidation runtime](../engineering/cache-revalidation-runtime.md)
- [Companion platform architecture work](https://github.com/findmydoc-platform/platform-architecture/issues/49)
