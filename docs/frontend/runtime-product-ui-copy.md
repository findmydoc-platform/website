# Runtime Product UI Copy pilot

Website Preview can serve the German `/auth/password/reset` page with an approved ui-copy catalog. The default submit button uses `auth.passwordRecovery.request.submit`. The [server adapter](../../src/features/uiCopy/passwordRecovery.ts) resolves the label once and passes it to the interactive form. The browser never selects a revision or fetches a catalog.

## Catalog selection

The [request configuration](../../src/i18n/request.ts) uses the [runtime loader](../../src/i18n/runtimeCatalog.ts) for `next-intl` lookups on this route. The [Payload Global `uiCopyDelivery`](../../src/globals/UiCopyDelivery/config.ts) is the sole source of `activeCommit` for each environment. S3 holds the locale files.

| Request or state | Result |
| --- | --- |
| Pilot disabled, another route or Production | The Website uses packaged messages. |
| Pilot enabled, no Global record yet | The Website uses packaged messages without reading S3. |
| Pilot enabled, valid `activeCommit` | All locale lookups in the render use the same commit. The Website reads the approved file for each requested locale. |
| The Global read fails, the stored reference is invalid or the loader cannot read a valid catalog | The request fails. The Website cannot substitute packaged messages for an active catalog. |

The pilot covers ordinary requests only. It excludes editing, Copy previews, Production activation and rollback. [ADR 044](../adrs/044-adr-website-runtime-product-ui-copy.md) binds personal previews to the author, session and draft. A fixed team review requires a signed-in Platform staff member with the content manager or admin role. Both previews require published Payload content even in Draft Mode.

## Before initialization

1. Apply the [Global migration](../../src/migrations/20261211_103549_add_ui_copy_delivery.ts) in Website Preview. It enables row-level security on both delivery tables without granting public access. Confirm the deployment uses the Preview database and a dedicated private catalog bucket. Keep the bucket separate from media uploads.
2. Set `UI_COPY_S3_BUCKET`, `UI_COPY_S3_ENDPOINT` and `UI_COPY_S3_REGION`. Use an HTTPS endpoint without embedded credentials, query parameters or fragments. Only local tests accept HTTP on loopback. Give only the Website server `UI_COPY_S3_ACCESS_KEY_ID` and `UI_COPY_S3_SECRET_ACCESS_KEY`. Use credentials scoped to `GetObject` and conditional `PutObject` under `catalogs/` in this bucket. Keep project-wide storage keys out of the pilot. Verify that the store enforces `If-None-Match: *` and prevents replacement. Establish how to [block or evict revoked artifacts](../engineering/cache-revalidation-runtime.md#product-ui-copy) before use.
3. Require reviewed changes on protected `main` in ui-copy, including changes to the workflow and exporter. Block force pushes and bypasses. Restrict its `website-preview` GitHub environment to `main`. Set `PREVIEW_OPERATOR_IDS` and `COPY_REVIEWER_IDS` there to comma-separated numeric GitHub user IDs. Follow the [ui-copy workflow instructions](https://github.com/findmydoc-platform/ui-copy/blob/cbcffdb952cb83d12e66c618a340e2764720f56f/README.md#initialize-website-preview) for environment protection and any required deployment access.
4. Choose a merged ui-copy PR with an independent approval on its exact head before merge. The German reset label must visibly differ from the packaged text. Both `cookieConsent` namespaces must match the running Website package because the consent controls stay mounted when visitors navigate away from the pilot route.
5. Set `UI_COPY_RUNTIME_PREVIEW=true` on the Website server in Preview only. The [server runtime policy](../../src/features/runtimePolicy/core.ts) checks `VERCEL_ENV` first and uses `DEPLOYMENT_ENVIRONMENT` when it is absent. The pilot requires Preview and rejects an explicit Production setting in either variable.
6. Confirm the Preview Global is empty. Record response time and transferred bytes for the packaged reset page on this build before the one-time write.

## One-time initialization

Once the workflow is on protected `main`, an authorized release operator starts **Initialize Website Preview** there with `pull_request` and `reviewed_commit`. Use the full lowercase SHA of the approved PR head. The [workflow](https://github.com/findmydoc-platform/ui-copy/blob/cbcffdb952cb83d12e66c618a340e2764720f56f/.github/workflows/initialize-preview.yml) requires a fresh manual dispatch. It checks the operator, approval, merge history and exporter inputs, then prepares both locale files.

The workflow sends `POST /api/ui-copy/initialize-preview` to Website Preview. Its JSON body contains `commit` and `files`, with the prepared JSON strings under `de` and `en`. The [Payload contract](../../src/endpoints/uiCopyPreviewContract.ts) verifies the signed GitHub Actions OIDC token in `Authorization: GitHubOIDC <token>`. It checks the issuer, repository and owner IDs, environment subject, workflow, branch and dispatch event. The audience `findmydoc:ui-copy:initialize-preview:<sha256>` binds the token to the digest of the commit and both files. A deployment protection bypass alone grants no Payload access.

Payload checks both catalogs against the running build's packaged keys and ICU inputs, then checks the German label. Only the Website server writes `catalogs/<commit>/de.json` and `catalogs/<commit>/en.json`. It reads each object back and verifies the bytes, including any file left by a partial upload. After both files are available, Payload sets `activeCommit` and `rollbackCommits: []` in one Global update. The Global rejects updates to an existing record. A unique database key lets only one concurrent initialization succeed.

| HTTP result | Meaning |
| --- | --- |
| `200` | The Website confirms the requested commit and empty rollback list after revalidation. |
| `400` | The request body has the wrong shape. |
| `403` | The target or caller is unauthorized. |
| `409` | A commit is already active or the stored bytes conflict. Do not overwrite the record or objects. |
| `422` | The keys or ICU inputs are incompatible, the German reset label fails the pilot check, or consent wording differs from the package. |
| `503` | Check storage and database access. A failed upload leaves the Global empty. An earlier successful file write can remain. Confirm the Global is still empty before a fresh dispatch. |
| `500` with `revalidation_failed` | The commit is active but revalidation failed. Check the [revalidation logs](../engineering/cache-revalidation-runtime.md#operational-visibility) before recovery. Repeating initialization cannot repair this state. |

## Verify ordinary requests

Open the German reset request page in an ordinary session. Compare the default button label in the server response and the hydrated form with the approved German text. Repeat the response-time and byte measurements on the same Website build with a warm cache. Record the environment, Website revision, catalog commit and results with the [pilot evidence](https://github.com/findmydoc-platform/website/issues/2533). The [engineering specification](https://github.com/findmydoc-platform/website/issues/2531) defines the wider rollout checks.
