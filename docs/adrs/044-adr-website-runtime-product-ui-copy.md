# ADR: Website runtime delivery of Product UI Copy

## Status

| Name | Content |
| --- | --- |
| Author | Sebastian Schuetze |
| Version | 1.1 |
| Date | 08.12.2026 |
| Amended | 10.12.2026 |
| Status | Approved |

Version 1.1 records the revised delivery decision during pilot implementation. The [engineering specification](https://github.com/findmydoc-platform/website/issues/2531) defines the rollout.

## Context

[ADR 041](./041-adr-shared-ui-copy-source-and-fallback.md) adopts an exact-version package for Website Copy. At source revision [`b357bd6970`](https://github.com/findmydoc-platform/website/tree/b357bd697085d3521f573e189dc5787d5c4f80b8), the [request configuration](../../src/i18n/request.ts) loads packaged German and English messages. Some Website adapters also import the package directly. A Copy change reaches the Website through a package update and deployment. Authors cannot check a saved draft in the running Website. Team review cannot revisit a fixed revision there.

This decision supersedes ADR 041's Website delivery and adoption decision. Its canonical repository, ARB, exporter, `next-intl`, German-source fallback, and ICU formatting decisions remain in force. Its reusable UI boundaries and package publication decisions also remain in force. The package contract for other consumers, including Clinic Dashboard, remains unchanged. [ADR 039](./039-adr-canonical-arb-ui-copy-catalogs.md) governs canonical ARB catalogs and metadata. [ADR 023](./023-adr-public-website-cache-and-revalidation-strategy.md) governs public cache policy.

## Considerations

- Pinned package delivery keeps the deployed version explicit, but each compatible wording change needs a Website deployment. Runtime delivery keeps versions explicit through commit identity and adds activation and cache ownership.
- A single mutable preview reflects current edits but cannot reproduce a review. The personal preview follows prepared saves. Team review fixes a commit.
- Payload Draft Mode could expose unpublished CMS content in a Copy preview. Separate authorization and published Payload reads let reviewers assess wording in public content.
- Cached data without its Copy dependency can retain an earlier version. Caching immutable catalogs by commit and locale and formatting after published data reads preserves the CMS cache boundary.
- Direct bucket access would require separate storage permissions for the editor and CI. Payload can enforce their roles while keeping bucket credentials on the Website server. A small Global holds delivery references. The bucket remains the store for prepared catalogs.

## Decision

### Selection and formatting

The Website owns one server-side Copy loader at the `next-intl` request boundary. On the first Copy read of a server render, it resolves one authorized catalog commit independent of locale. Request configuration, explicit locale lookups, metadata, pages, shared layouts, and migrated feature adapters use that selection. Every locale lookup within that render uses the same commit. The server sends finished wording or only the messages needed by interactive components. When a visible view changes revision, page content and shared layout wording change coherently, including client navigation.

The loader selects the latest successfully prepared draft commit for a personal preview. Team review uses its fixed prepared commit. Ordinary requests use the active commit for their environment. Adapters that import the package directly move to this boundary as their areas join the rollout.

Payload owns menu configuration, order, and CMS-owned labels. Catalog-owned labels for recognized targets come from the selected Copy. Website features own the usage and preview-state mapping for their keys and localized routes. A shared key can have multiple placements.

The ui-copy editor and trusted CI prepare immutable JSON per commit and locale with the shared exporter. German source messages remain required. Missing generic English messages use the prepared German fallback while ICU values use the requested locale.

The Website owns server-side Payload operations for the private S3-compatible catalog bucket. Payload authorizes each operation before the Website reads or writes an object. The editor may submit artifacts for its authorized drafts. Trusted CI has separate permission to submit review artifacts. Neither caller can replace an approved artifact. The Website loader reads the authorized artifact through this server integration. Bucket credentials stay on the Website server.

### Preview authorization and Payload publication

Personal preview binds the signed-in author and active session to that author's draft. The Website checks the session, binding, and lifetime on every preview render. A successfully prepared autosave signals the open preview to refresh. The refresh itself grants no access. Ended or expired sessions and other users receive an explicit access or expiry notice without draft wording.

Team review opens the exact prepared PR commit in a full navigable Website. On every render, the Website requires a signed-in Platform staff member with the content manager or admin role. The link identifies the commit and is not an authorization credential. A later PR head requires renewed review. The earlier review remains fixed to its original commit. Unauthorized callers receive a preview error without the review wording.

Both Copy previews use published Payload content, even if Payload Draft Mode is active in the same browser. They may reuse existing published Payload data caches. Authorization, preview selection, and preview responses are request-bound and never enter persistent public caches. Reuse the route-refresh interaction from Payload Live Preview. Copy preview has its own authorization.

### Activation and rollback

The Website owns the Payload Global `uiCopyDelivery`. Preview and Production have independent state. In each environment the Global is the sole source of `activeCommit` for all locales. It also stores `rollbackCommits`, a list of up to three distinct earlier live commits that excludes the active commit. The Global stores references. Catalog files stay in S3. No new Payload collection is required.

After review and merge, an authorized operator runs a trusted ui-copy GitHub Actions workflow. The workflow verifies review and merge provenance and checks that the merged candidate matches the accepted review. It checks compatibility of keys and ICU placeholders with the running Website build. Only that workflow can request a change to the active or rollback references through Payload. Payload updates both references together. A failed check leaves them unchanged. Activation uses the exact files from review.

Rollback uses the same authorization and compatibility checks to select an earlier approved, retained commit. Compatible text-only activation does not require a Website deployment. Application code and compatibility changes continue through the joint platform release.

### Artifact retention

Keep the active and rollback catalogs, the last successfully prepared commit of each open draft, and fixed commits for open team reviews. Keep approved candidates while they await activation. An artifact becomes eligible for deletion after 30 continuous days without any of these references. A new reference ends that period. Preview links to removed artifacts show an expiry notice. Git retains the change history.

## Public cache contract

The classification is `public-cached`. The table records the source baseline and the required runtime contract. It does not claim the new loader or activation event already exists.

| Output or dependency | Source baseline and identifiers | Required ownership and invalidation |
| --- | --- | --- |
| Active Copy reference | The planned `uiCopyDelivery` Global holds the active commit for its environment. This reference is mutable. | Read it once per server render and keep it outside persistent caches. Classify the Global as `public-cached` because it affects shared public output. Register the dependency under `global:uiCopyDelivery` in the cache policy catalog. |
| Prepared approved catalog | One immutable artifact per Git commit and locale. These are runtime cache dimensions independent of the package version. | Website caches approved artifacts by commit, locale, and storage source. A reference change selects a different key without evicting old artifacts for freshness. Draft and review authorization and responses stay request-bound. |
| Clinic Detail public server data | [`getClinicDetailServerData`](../../src/utilities/clinicDetail/serverData/getClinicDetailServerData.ts) caches `clinic-detail-server-data-v7` by clinic ID, slug, and locale. Tags include `surface:clinic-detail`, `surface:clinic-detail:<id>`, clinic entity and slug tags, and related collection tags. The cached mapping formats a catalog-derived media alt text. Its identity lookup has a separate slug key and tags. | Website moves Copy formatting after the public data-cache read. Existing clinic and related-content hooks continue to own pure Payload data and its tags. Activation must refresh saved rendered output containing the formatted result without flushing pure data caches. |
| Listing Comparison public server data | [`getListingComparisonServerData`](../../src/utilities/listingComparison/serverData/getListingComparisonServerData.ts) caches `listing-comparison-server-data` by locale and normalized filter, pagination, sorting, and price state. Its tags include `surface:listing-comparison`, collection tags, and `surface:sitemap:pages`. The cached result formats the Home and Clinics breadcrumb labels. A separate facet cache holds taxonomy data. | Website moves Copy formatting after the data-cache read. Existing collection hooks retain ownership of published data and facet invalidation. Copy activation must not invalidate the query-state matrix or pure data tags. |
| Shared chrome and public routes | [`publicChrome`](../../src/features/uiCopy/publicChrome.ts) supplies catalog-owned navigation and footer labels. Header and Footer globals have `global:header`, `global:footer`, and `surface:public-chrome` policy dependencies. [`getCachedGlobal`](../../src/utilities/getGlobals.ts) caches Payload globals by namespace, slug, depth, and optional locale. These global tags belong to CMS data, not a catalog revision. | Website owns Copy-dependent rendered output across the routes using chrome, including both localized route families. Global data caches and their hook ownership remain unchanged. Invalidate Copy-bearing output only where the deployed rendering and cache behavior persists it. |
| Pages and metadata | German and English About and clinic-partner routes declare a 600-second revalidation interval. Clinic Detail and Listing Comparison route wrappers are force-dynamic. The [root layout](https://github.com/findmydoc-platform/website/blob/b357bd697085d3521f573e189dc5787d5c4f80b8/src/app/%28frontend%29/layout.tsx) reads request headers, cookies, and Draft Mode. Auth preview and reset requests are request-bound. A route interval alone does not establish that its complete output is cached. | Website owners identify Copy-bearing route, metadata, and shared-layout outputs as each area migrates. These include `/about`, `/en/about`, `/partners/clinics`, and `/en/partners/clinics`. They include `/clinics/[slug]`, `/en/clinics/[slug]`, `/listing-comparison`, `/en/listing-comparison`, and routes that use shared chrome. The pilot `/auth/password/reset` renders per request and needs no persistent preview response invalidation. Include a bounded path or layout dependency only if output is actually persisted. |

After the Global update commits, the Website submits a revalidation event with the previous and new active commits for the target environment. The Website owner uses the existing [cache policy](../../src/utilities/cachePolicy/index.ts), [planner](../../src/utilities/cacheRevalidation/planner.ts), and [executor](../../src/utilities/cacheRevalidation/executor.ts) for affected outputs. The executor invalidates planned tags before paths and reports failures. The activation integration must handle those failures.

Once activation or rollback completes, new ordinary requests must select the newly active commit. Old in-flight renders must not restore stale public output after the operation completes. The workflow reports success only after the reference update and affected output invalidation succeed. Failures must remain visible for recovery.

The Website activation adapter owns the new invalidation event. Use `shared-public` for shared Copy output and retain the existing `critical-public` or `aggregated-public` policy for affected routes. Use the existing Global tag family for persistent output that depends on `global:uiCopyDelivery`. Invalidate only the matching Copy tags and affected localized routes or layouts in the target environment. Leave immutable catalog entries and pure Payload data caches in place. The plan must not enumerate filter or pagination query combinations.

The current executor passes path strings to `revalidatePath` without a route type. If persisted output requires a dynamic route pattern or layout invalidation, the implementation must extend that boundary or use a verified alternative. It must supply the required route type. This requirement does not assert that such output is currently persisted. Sitemap and discovery outputs need Copy invalidation only when their actual output depends on Copy. Personal preview refresh never triggers public invalidation.

## Rollout and consequences

The first integration targets `auth.passwordRecovery.request.submit` on the German `/auth/password/reset` form in Website Preview. Before extending coverage, the Website owner records evidence for the approved pilot behavior and performance. The [engineering specification](https://github.com/findmydoc-platform/website/issues/2531) defines the pilot and verification details.

Before production rollout, the Website owner verifies activation and rollback with warm public caches. Verification covers active-reference freshness, Preview isolation from Production, and the published Payload data boundary. The running Website must have a compatible approved catalog before activation. Migrating shared chrome and other adapters requires corresponding usage mapping and cache dependency verification.

The decision enables compatible reviewed wording to change without a Website deployment and makes review reproducible. It adds server-side catalog availability, authorization, compatibility, retention, and invalidation obligations. The approved design does not itself implement or deploy those capabilities.

## References

- [Engineering specification](https://github.com/findmydoc-platform/website/issues/2531)
- [Preview, storage, activation, and cache decision](https://github.com/findmydoc-platform/website/issues/2363#issuecomment-7466737046)
- [Editor workflow decision](https://github.com/findmydoc-platform/website/issues/2517#issuecomment-7484556218)
- [Website and Payload integration decision](https://github.com/findmydoc-platform/website/issues/2530#issuecomment-7493181976)
- [Cache revalidation runtime](../engineering/cache-revalidation-runtime.md)
- [Companion platform architecture work](https://github.com/findmydoc-platform/platform-architecture/issues/49)
