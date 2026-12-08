# Runtime Product UI Copy pilot

[ADR 044](../adrs/044-adr-website-runtime-product-ui-copy.md) defines the delivery decision. The current pilot applies to the German password-reset request page in Website Preview. Other routes and Production continue to use the packaged catalog.

The pilot is enabled only when the server runtime is Preview and `UI_COPY_RUNTIME_PREVIEW` is `true`. A server with the pilot enabled requires these private environment variables:

- `UI_COPY_S3_BUCKET`: the dedicated private catalog bucket.
- `UI_COPY_S3_ENDPOINT`: the S3-compatible endpoint.
- `UI_COPY_S3_REGION`: the bucket region.
- `UI_COPY_S3_ACCESS_KEY_ID` and `UI_COPY_S3_SECRET_ACCESS_KEY`: server-side read credentials.

The Website reads `active.json` from that bucket. Its `commit` property identifies a full lowercase Git SHA. The corresponding prepared locale catalog is stored at `catalogs/<commit>/<locale>.json`. Each catalog uses the nested `next-intl` message shape and includes the reset request button. The active reference is read per server render. Immutable catalogs are cached by commit, locale, bucket, and endpoint. The Website does not give storage credentials or bucket access to the browser.

The reference and catalog must be prepared and approved before the pilot is enabled. Missing configuration, an invalid reference, a missing object, or an invalid catalog fails the request. The pilot does not silently substitute package wording for a failed active catalog. The package remains the source when the pilot is disabled.

The Copy owner assigns the catalog its immutable-artifact cache policy. The policy does not prove that the bucket prevents an object from being overwritten, or that the active commit is approved. A commit-shaped path does not provide either guarantee. Deleting an object also does not evict an existing cached copy. Before enabling the pilot, establish approved-artifact and no-overwrite controls, scoped Website read access, and a way to block or evict retired or revoked artifacts. Supabase Storage S3 access keys bypass RLS and can access every bucket in the project. They do not establish read-only access. The current pilot does not implement these controls.

This pilot does not implement author or team previews, production activation, rollback, or storage administration. The [engineering specification](https://github.com/findmydoc-platform/website/issues/2531) defines those later steps and the Preview verification evidence.
