# Runtime Product UI Copy

Website requests resolve approved Product UI Copy from the environment's active catalog when runtime delivery is enabled. The [request configuration](../../src/i18n/request.ts) and [runtime loader](../../src/i18n/runtimeCatalog.ts) select one commit per render for both languages. Server adapters pass formatted text or the messages needed by interactive controls to the browser. The [German password-reset form](../../src/features/uiCopy/passwordRecovery.ts) was the first path verified against runtime delivery. See [Website coverage](#website-coverage) for the routes and shared controls that use it today.

## Catalog selection

The [Payload Global `uiCopyDelivery`](../../src/globals/UiCopyDelivery/config.ts) owns the active commit in each environment. The Website stores the two prepared locale files in the private Supabase Storage bucket. Preview and Production have independent delivery state and object paths.

| Request or state | Result |
| --- | --- |
| Ordinary request with runtime delivery disabled or an uninitialized Global | The Website uses packaged messages. |
| Ordinary request with runtime delivery enabled and a valid `activeCommit` | All locale lookups use that commit. The Website loads the approved locale files. |
| A Global read fails, its active reference is invalid, or the approved catalog is missing or invalid | The runtime request fails closed. |
| Authorized personal or team preview | The Website uses the draft's latest prepared save or base, or the team's fixed review revision. Both previews read published CMS content. |

[ADR 044](../adrs/044-adr-website-runtime-product-ui-copy.md) defines the selection, access, and cache contracts.

## Personal Copy preview

The [personal editor](https://github.com/findmydoc-platform/ui-copy#personal-editor-pilot) displays the active Production catalog and its commit in Published Copy. It shows the Preview commit separately. If Production uses packaged copy, the editor distinguishes disabled delivery from an uninitialized Global and can open a draft based on Preview. Preview-only installations without a Production reader also label Preview as the draft source. If a configured Production read fails, authors can reopen retained drafts while the editor reports the failed read and pauses creation of new drafts.

The Preview server reads status through a fixed Production-only Payload operation. Set a dedicated `UI_COPY_PRODUCTION_READ_TOKEN` on both Website environments. The operation has no delivery write access and serves exact catalog bytes only for the current active Production commit. The Production read token and the editor service token grant different access and use separate credentials. When an author starts from Production, Preview verifies the requested commit, the two locale digests, and compatibility with its build before storing the immutable base under the new draft's private object keys. Retention protects that base while the draft is open. An existing draft keeps its original source and base commit after activation or rollback.

Drafts start in German and restore the last selected language when the author reopens them. The `admin` and `content-manager` roles can list their own drafts across sign-in sessions. Opening or reopening issues a new eight-hour personal preview lease for the current Supabase session. Ending the draft revokes its lease. The author can reopen it while its artifacts are retained.

Configure the same server-only `UI_COPY_EDITOR_SERVICE_TOKEN` on the Website and editor servers. The editor owns GitHub access. The Website owns storage and the Platform session. [Editor settings](https://github.com/findmydoc-platform/ui-copy#personal-editor-pilot) · [Platform architecture #49](https://github.com/findmydoc-platform/platform-architecture/issues/49)

Enable Secure Backend Access with OIDC Federation and expose Vercel system environment variables on `findmydoc-portal`. On the editor project, add `findmydoc-portal` under Deployment Protection > Trusted Sources > Vercel Projects. Allow calls from Website Preview to the editor deployment environment used by the Website. Protect the editor deployment with Vercel Authentication. [Vercel Trusted Sources](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/trusted-sources#add-another-vercel-project) · [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication)

### Generated Vercel Preview URL

Run [Deploy Preview](../../.github/workflows/deploy-preview.yml) on the reviewed Website branch. Set `WEBSITE_PREVIEW_REF` to that branch and `EDITOR_DEPLOYMENT_ORIGIN` to the exact HTTPS origin of the reviewed editor deployment. Use the generated `findmydoc-ui-copy-editor-<deployment-id>-findmydoc.vercel.app` hostname with its nine-character deployment ID. The editor deployment must support relative asset and configuration URLs. [Vercel generated deployment URLs](https://vercel.com/docs/deployments/generated-urls)

```bash
gh workflow run deploy-preview.yml --ref "$WEBSITE_PREVIEW_REF" \
  --raw-field "copy_editor_service_origin=$EDITOR_DEPLOYMENT_ORIGIN"
```

The optional `copy_editor_service_origin` input sets `UI_COPY_EDITOR_SERVICE_ORIGIN` and `UI_COPY_RUNTIME_PREVIEW=true` only for the resulting deployment.

For an approved Preview [activation and rollback test](#activate-or-roll-back-a-reviewed-revision), the authorized release operator dispatches the same command with `--raw-field enable_copy_release_test=true` and the editor origin. The workflow sets `UI_COPY_RELEASE_OPERATOR_IDS` for that deployment to the initiating GitHub account's numeric ID. The release workflow still verifies the approved revision and signed request. Leave the input unset for an authoring-only deployment.

The release workflow targets `preview.findmydoc.eu`, not the generated deployment URL. Before testing, follow [Reserve the shared Preview alias](../deployment-runbook.md#reserve-the-shared-preview-alias): record the current target, reserve the alias, wait for queued Preview deployments, point the alias at the generated deployment, and verify its target. Keep the reservation through activation and rollback. After the test, restore the previous qualified deployment and verify the alias before deleting the reservation. Remove any temporary release variables and trusted-source configuration used for the test. Deleting the reservation alone does not restore the alias.

Use the Website deployment URL listed for that deployment, which the Website identifies from `VERCEL_URL`. On that exact origin, open `/admin/login` and sign in as Platform staff. Then open `/copy-editor/index.html` in the same browser session. Vercel Authentication grants access to the deployment. The Platform staff session grants access to authoring and the personal preview.

The Website serves the shell, its fixed list of static files, and browser configuration under `/copy-editor`. It reads the static files from the pinned editor deployment using its Vercel invocation token. The browser keeps the editor API and the personal iframe on the Website origin. The authoring API checks the request origin and browser fetch metadata for reads, and requires the Website's exact `Origin` header for writes. Payload still checks the current staff role and draft access.

Keep `UI_COPY_WEBSITE_ORIGIN=https://preview.findmydoc.eu` on the editor server to preserve its direct-mode configuration. The signed review and activation workflows keep their existing Website Preview alias. The browser shell opt-in applies only to the generated Website Preview deployment.

### Separate editor origin

Without `UI_COPY_EDITOR_SERVICE_ORIGIN`, set `UI_COPY_EDITOR_ORIGIN` on Website Preview to the editor's exact HTTPS origin. The hosted editor uses a separate `findmydoc.eu` subdomain on the default HTTPS port. Set `UI_COPY_WEBSITE_ORIGIN` on the editor server to `https://preview.findmydoc.eu`. Sign in as Platform staff on Website Preview before opening the editor in the same browser session. Open both origins directly first if Vercel Authentication requires sign-in.

Set Vercel Authentication to **All Deployments** on the editor project to protect its custom domain. On the Website project, add `/api/ui-copy/editor` to Deployment Protection's OPTIONS Allowlist. Vercel matches path prefixes for preflight requests. Website Payload checks the exact editor origin for CORS and authenticates authoring requests. [Vercel OPTIONS Allowlist](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/options-allowlist)

### Draft preparation and personal preview

For catalog reads, preparation, review handoffs, and delivery status, the Website sends its invocation token in `x-vercel-trusted-oidc-idp-token` to the configured editor origin. The editor still requires the separate service bearer. Local runs use the service bearer. [Website editor transport](../../src/features/uiCopy/editorService.ts)

The [Payload operations](../../src/endpoints/uiCopyAuthorEditor.ts) check the current author and draft before asking the editor server to save a message in the current draft language. Each save uses the latest prepared revision, or the approved base for the first save. Payload accepts both prepared files only when their messages match that revision with the requested change. A German edit also updates the English runtime fallback when the English ARB has no original translation. Edits preserve the message's ICU arguments. The Website writes them under `drafts/<draft-id>/catalogs/<commit>/`. Storage policies must deny direct access to `drafts/` as well as `catalogs/` for anonymous and signed-in users. The Website records a save only after both files are available. If preparation or storage fails, the preview keeps showing the last successful save, or the base if there is none. Git may already contain the failed or interrupted attempt.

The [preview route](<../../src/app/(frontend)/ui-copy-preview/[draft]/[[...page]]/page.tsx>) renders states registered by the running build, including the reset form and its expired-link state without sending a reset email. The open iframe refreshes after a successful save. Each render checks the current author, Supabase session and draft lease before reading draft artifacts. An earlier lease stays revoked after reopening. An expired or ended draft displays an access notice. The route uses published Payload data even if the browser has a Draft Mode cookie.

The Website composes [feature-owned usage mappings](../../src/features/uiCopy/usage/registry.ts) for the running build. The editor uses ARB messages and metadata for search and details. Authors can edit the messages marked editable by the running Website build in one draft across pages, components and languages. A shared key has one text field per language and lists each mapped placement. Messages remain searchable when they have no direct preview state. Cookie consent copy and the protected wording for inquiry consent, account authorization and privacy disclosures are read-only in the editor.

The editor shell, draft operations, and preview responses are private and uncached. They do not update the delivery Global, emit invalidation events, or use the approved catalog cache for draft files. Their cache classification is `no-public-impact`. [Public cache dependencies](../engineering/cache-revalidation-runtime.md#product-ui-copy)

## Team Copy review

The author sends the last successfully prepared PR head from the editor. The editor marks the open PR ready and dispatches the review workflow on `main`. The Website holds the exact handoff while the workflow fetches the two ARB blobs. The reusable job runs its pinned exporter, submits the files to Payload, and adds the fixed preview link to the PR after Payload confirms both files. The editor shows the same link and every changed runtime message by key and language, with text from the draft base and the fixed review. Another autosave changes the personal preview and marks the earlier review as stale. Sending the newer commit creates a new review link.

The [team preview](<../../src/app/(frontend)/ui-copy-review/[draft]/[commit]/[[...page]]/page.tsx>) checks the current Payload staff role on every render. Content managers and admins can open the link in the full Website. Supported navigation, including the locale-specific home link, keeps the same fixed review commit. Reviewers can switch between German and English on a password reset preview state without leaving that commit or state. Both personal and team previews use the published Page rendition even when the browser has a Draft Mode cookie.

The [review operation](../../src/endpoints/uiCopyStoreReview.ts) uses a separate GitHub Actions OIDC identity. The token must bind the draft, PR number, commit and both files to the store-review action. For each current editor save, Payload records a SHA-256 digest of both locale files. The review operation checks both digests before storing the exact prepared files under the immutable `catalogs/<commit>/` keys. The receipt is written only after both files are confirmed, with a SHA-256 digest for each locale. Editor draft writes use `drafts/<draft-id>/` keys and cannot create review receipts. Review handoffs, receipts, and rendered previews stay private and outside persistent public caches.

1. Configure two separate GitHub Apps on the hosted editor, each installed only on `findmydoc-platform/ui-copy`. The authoring App needs repository Contents and Pull Requests write access and uses `UI_COPY_EDITOR_GITHUB_APP_{CLIENT_ID,INSTALLATION_ID,PRIVATE_KEY}`. The review dispatch App needs repository Actions write access and uses `UI_COPY_REVIEW_DISPATCH_APP_{CLIENT_ID,INSTALLATION_ID,PRIVATE_KEY}`. The static `UI_COPY_EDITOR_GITHUB_TOKEN` and `UI_COPY_REVIEW_DISPATCH_TOKEN` are for local `npm run editor:start` only. [Editor GitHub App settings](https://github.com/findmydoc-platform/ui-copy/blob/f69f7f6acfa41fa94726e7361c3814038459bf7c/README.md#personal-editor-pilot)

   Set `PREVIEW_REVIEW_DISPATCH_ACTOR_ID` in the ui-copy repository and `UI_COPY_REVIEW_ACTOR_ID` on Website Preview to the numeric bot user ID of the review dispatch App. Resolve it with `gh api 'users/<app-slug>%5Bbot%5D' --jq .id`. The App client ID and installation ID identify the App and its installation respectively. [GitHub App bot user ID](https://github.com/actions/create-github-app-token#create-a-git-committer-string-for-an-app-installation)
2. Keep the reusable workflow's pinned commit reachable in ui-copy. Inspect the reusable workflow, the script it runs, and its locked exporter dependencies. Set `UI_COPY_REVIEW_WORKFLOW_SHA` to the same full commit SHA used by the caller workflow. The Website verifies both reusable workflow claims as well as the caller workflow, dispatch event, repository and owner IDs, and actor.
3. If Website Preview is protected, configure the GitHub Actions External Services rule on the Website project for the exact review workflow identity and Preview target. The workflow sends a short-lived Vercel Trusted Sources token and a separate GitHub Actions token bound to the review request. If one authorized run uses a temporary `PREVIEW_REVIEW_BYPASS`, remove the GitHub secret and revoke the Vercel credential when the run finishes. [Review workflow claims](https://github.com/findmydoc-platform/ui-copy#team-review-in-website-preview)

[GitHub reusable workflow identity](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-with-reusable-workflows) · [Platform architecture #49](https://github.com/findmydoc-platform/platform-architecture/issues/49)

## Before initialization

1. Apply the [Global migration](../../src/migrations/20261211_103549_add_ui_copy_delivery.ts) in Website Preview. It enables row-level security on both delivery tables without granting public access. Verify that the Preview database and the existing `S3_BUCKET` belong to the intended Supabase project. Keep the bucket private. Check that Storage policies deny anonymous and signed-in users direct access to `catalogs/`.
2. Verify the existing `NEXT_PUBLIC_SUPABASE_URL` and server-only `SUPABASE_SERVICE_ROLE_KEY` for that project. Use the HTTPS origin without a path, credentials, query or fragment. Only tests accept HTTP on loopback. The service role has broad project permissions. The `catalogs/` prefix separates object names and grants no access rights. Keep the key out of the browser and the ui-copy workflow. Establish how to [block or evict revoked artifacts](../engineering/cache-revalidation-runtime.md#product-ui-copy) before use.
3. Set the ui-copy repository variable `PREVIEW_OPERATOR_IDS` to the comma-separated numeric GitHub IDs of authorized release operators. For this one-time Preview pilot only, an authorized person's merge of the catalog PR into `main` approves its exact head. The same person can dispatch the workflow. The pilot requires no second reviewer, protected branch or GitHub environment.
4. Record the full head SHA of the approved catalog PR. The German reset label must visibly differ from the packaged text. Both `cookieConsent` namespaces must match the running Website package because the consent controls stay mounted when visitors navigate away from the pilot route.
5. Independently inspect the current ui-copy `main` commit, including the workflow, its scripts and the exporter. On the Website Preview server, set `UI_COPY_PREVIEW_WORKFLOW_SHA` to that commit's 40 lowercase hexadecimal digits. Set `UI_COPY_PREVIEW_OPERATOR_ID` to the dispatcher's single positive decimal GitHub user ID. If `main` changes before dispatch, inspect the new revision before updating the pin.
6. Set `UI_COPY_RUNTIME_PREVIEW=true` on the Website server in Preview only. The [server runtime policy](../../src/features/runtimePolicy/core.ts) checks `VERCEL_ENV` first and uses `DEPLOYMENT_ENVIRONMENT` when it is absent. The pilot requires Preview and rejects an explicit Production setting in either variable.
7. Confirm the Preview Global is empty. Record response time and transferred bytes for the packaged reset page on this build before the one-time write.

## One-time initialization

The designated release operator starts **Initialize Website Preview** on ui-copy `main`. Set `pull_request` to the catalog PR number and `reviewed_commit` to the full lowercase SHA of its approved head. The [workflow](https://github.com/findmydoc-platform/ui-copy/blob/main/.github/workflows/initialize-preview.yml) checks the dispatcher and the person who merged the PR against `PREVIEW_OPERATOR_IDS`. It verifies the head and merge history, checks the exporter inputs and compares the prepared locale files with the merged result.

If Vercel protects Website Preview, create a temporary Vercel automation bypass credential and store it as the dedicated `PREVIEW_INIT_BYPASS` repository secret in `findmydoc-platform/ui-copy` before dispatch. Keep the secret available while the authorized job is queued and running. Remove the secret as soon as that job finishes. Revoke the temporary Vercel credential when verification ends, including on failure or cancellation. If dispatch fails before GitHub schedules the job, remove the repository secret and revoke the Vercel credential immediately.

The workflow sends `POST /api/ui-copy/initialize-preview` to Website Preview. Its JSON body contains the approved catalog `commit`, `files` with prepared JSON strings under `de` and `en`, and the originating PR number in `pull`. The Website also accepts the body from an older trusted initializer and records the exact signed commit and file digests. The [Payload contract](../../src/endpoints/uiCopyPreviewContract.ts) verifies the signed GitHub Actions OIDC token in `Authorization: GitHubOIDC <token>` before it accepts a catalog.

- The issuer, repository and owner IDs, [immutable branch subject](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims), workflow path and `main` ref must match. Only a fresh `workflow_dispatch` with `run_attempt` equal to `1` and no GitHub environment qualifies.
- Both `sha` and `workflow_sha` must match the independently inspected `main` commit. The `actor_id` must match the operator configured on the Website server. Missing or invalid settings deny initialization.
- The audience `findmydoc:ui-copy:initialize-preview:<sha256>` binds the token to the exact parsed request body, including `pull` when the trusted workflow supplies it.

Payload checks both catalogs against the running build's packaged keys and ICU inputs, then checks the German label. The [server adapter](../../src/globals/UiCopyDelivery/catalog.ts) verifies that the bucket is private before uploading. It uses the Supabase Storage client with `upsert: false` to create only `catalogs/<commit>/de.json` and `catalogs/<commit>/en.json`. The [Payload S3 plugin](../integrations/storage.md) handles media upload collections. The pilot adds no upload collection.

The Website reads each object back and checks the exact bytes. Only a duplicate key allows it to reuse an existing file after a partial upload. Any byte difference stops initialization. The Website records uncompleted uploads in retention. After both files pass, Payload saves the exact bootstrap proof and sets `activeCommit` and `rollbackCommits: []` in one Global update. The Global rejects updates to an existing record. A unique database key lets only one concurrent initialization succeed.

| HTTP result | Meaning |
| --- | --- |
| `200` | The Website confirms the requested commit and empty rollback list after revalidation. |
| `400` | The request body has the wrong shape. |
| `403` | The target or caller is unauthorized. |
| `409` | A commit is already active or the stored bytes conflict. Do not overwrite the record or objects. |
| `410` | A tracked artifact of this commit has expired. Use a fresh approved catalog. |
| `422` | The keys or ICU inputs are incompatible, the German reset label fails the pilot check, or consent wording differs from the package. |
| `503` | Check storage and database access. A failed upload leaves the Global empty. An earlier successful file write can remain. Confirm the Global is still empty before a fresh dispatch. |
| `500` with `revalidation_failed` | The commit is active but revalidation failed. Check the [revalidation logs](../engineering/cache-revalidation-runtime.md#operational-visibility) before recovery. Repeating initialization cannot repair this state. |

## Activate or roll back a reviewed revision

An authorized operator dispatches the [ui-copy Preview release workflow](https://github.com/findmydoc-platform/ui-copy#release-or-roll-back-website-preview-copy).
The pinned reusable job verifies a current authorized human approval of the fixed review head, the merge into current
`main` and matching ARB blobs. The job runs the exporter from its inspected checkout. It sends a request bound to that
workflow, operation, commit, receipt digests and expected active revision. Payload verifies the stored files against the
review receipt and the running build. Rollback repeats the same checks and requires the target in the retained rollback
list. Rolling back to the initial Preview catalog uses its [bootstrap proof](#restore-the-initial-preview-catalog).

Activation and rollback update `activeCommit` and `rollbackCommits` in one Global mutation. The Website serializes both
operations with artifact retirement. It then uses the existing planner and executor for `global:uiCopyDelivery`.
Ordinary frontend renders read the active reference once and select immutable files by commit. HTML and RSC responses
that include Copy read request headers and stay dynamic. Revalidation leaves CMS caches and previous immutable catalog
entries in place. If revalidation fails,
the workflow reports the failure and the same run can retry the pending invalidation. An operator can abort a pending
operation only if the Global still matches the pre-mutation version.

### Retire older artifacts

The separately authorized Preview retention workflow reads the current GitHub state for known team review PRs. For
closed unmerged PRs, it compares the latest close or reopen event with a second PR read. Payload checks that evidence
against the registry under the delivery guard. It protects active and rollback catalogs, each open draft's base and most
recent successful preparation, fixed snapshots for open team reviews, and merged candidates until activation.

The first verified observation without a protected reference starts the 30-day clock. An open reference resets it. A new
close event restarts the clock even if the PR reopened and closed again between sweeps. If the workflow cannot reconcile
GitHub's state and event history, or if Website cannot verify the reference set, it leaves the objects in place.
Website marks a retired review expired under the same guard that protects publication, then removes its locale files.
Reopening the PR in GitHub cannot revive the retired link. Send a newly prepared revision for another team review.

Storage stays in the existing private bucket. Retention and transition records use Payload's internal key-value
collection. If a runtime exit leaves the delivery guard behind, an operator needs to verify that the owning request and
any storage work have stopped before repairing the guard through authenticated application maintenance.

## Production rollout

Use the regular joint platform release for Website code and changes to the catalog compatibility contract. Apply the
existing delivery Global migration to Production. Keep `UI_COPY_RUNTIME_PRODUCTION` disabled while establishing a
compatible active baseline. Personal authoring, personal previews, team previews, team-review storage and the
one-time Preview initialization use Preview only.

Production uses its existing environment-specific DS3 project and private `S3_BUCKET`. It stores approved files
under `production/catalogs/<commit>/<locale>.json`. Preview uses its existing catalog and draft prefixes. Confirm that
storage denies direct access by browser users, the editor, and GitHub Actions. Only Website Payload uses the
server-side credentials. Each environment keeps its own delivery Global, receipts and retention records in its own
Payload database. [Platform architecture boundary](https://github.com/findmydoc-platform/platform-architecture/issues/49)

1. On Production, set `UI_COPY_PRODUCTION_RELEASE_WORKFLOW_SHA` to the inspected full SHA used by the
   [Production caller](https://github.com/findmydoc-platform/ui-copy/blob/main/.github/workflows/release-website-copy-production.yml).
   Set `UI_COPY_PRODUCTION_RELEASE_OPERATOR_IDS` to the matching immutable GitHub user IDs. Set the same two
   values on Preview for the read-only promotion proof. If Preview is protected, its Vercel Trusted Sources policy
   must accept that pinned workflow's GitHub identity. Production release and Preview release use distinct
   body-bound audiences and pinned workflow paths.
2. With the joint release running and the public flag still off, dispatch the Production workflow with `activate`,
   the exact approved and merged ui-copy PR head, and `expected_active=empty`. Preview verifies the fixed review
   receipt and both file digests. Production accepts only the digest-bound request from the trusted job. It checks
   exact keys and ICU inputs against the running build before saving the two immutable objects. A later mismatch
   or incomplete write prevents the reference change. The first activation starts with an empty rollback list.
3. Record the deployed Website revision, catalog commit, review PR, verification result and exact workflow pin in
   the release record. Confirm the approved baseline is active before enabling `UI_COPY_RUNTIME_PRODUCTION=true`
   for ordinary Production requests. Keep the public flag off while establishing a new compatible baseline when
   a joint release changes keys or ICU arguments.
4. For a compatible wording change, use the same release workflow with the current active full SHA. Rollback uses an
   earlier retained active revision's PR and full SHA. The operator and review checks run again. Payload reads the
   Production receipt and files and checks them against the running build. Supply the original expected reference
   when recovering an incomplete operation. A new run cannot take over an already committed transition.
5. For Production retention, configure `UI_COPY_PRODUCTION_RETENTION_WORKFLOW_SHA` and
   `UI_COPY_PRODUCTION_RETENTION_OPERATOR_IDS` from the separate
   [Production retention caller](https://github.com/findmydoc-platform/ui-copy/blob/main/.github/workflows/retention-website-copy-production.yml).
   Production cleanup applies the same protected reference and 30-day checks to its own catalog inventory.

### Website coverage

| Output | Catalog boundary |
| --- | --- |
| Public chrome, navigation, footer, error views and language controls | German and English pages use the same selected revision for translated controls and labels. Header, footer and CMS menu configuration retain their published Payload dependencies. The standalone Holding-mode proxy uses packaged error wording before the normal application render. |
| Clinic detail, maps, reviews and inquiry creation | Request adapters format published clinic data after the persistent data reads. Form and map fragments include only the needed messages. Signed inquiry evidence preserves the consent shown in the visitor's form. A legacy submission from an already-open page can use the packaged wording. |
| Listing Comparison and saved clinics | Presentation formats raw comparison data after the result and facet cache reads. Patient-account data and saved clinic lookups remain request-bound. |
| Home, About, Contact, clinic partners and application, English and German blog archives and articles | Page, metadata, form and chrome adapters use the request catalog. Payload continues to own published article and editorial page text. |
| Visitor authentication and patient account | Active wording covers normal requests. Preview-only example states cannot open a real patient record, action link or form submission. Production keeps the existing authentication and patient access checks. |

The Website package supplies the fallback for an environment without an enabled active reference and the format
contract for activation. Storybook fixtures and compile-time message types also import the package.
[ADR 044](../adrs/044-adr-website-runtime-product-ui-copy.md) · [Rollout verification](https://github.com/findmydoc-platform/website/issues/2543)

## Restore the initial Preview catalog

To roll back to the original pilot, dispatch Preview rollback with ui-copy PR 20 and head `6e08cba67609c2ebbd6db108f372369ac12904c2`. The merge-only pilot approval covers this Preview rollback while that commit is retained and compatible. The workflow rechecks the exact merged catalog input. Payload verifies the pinned SHA-256 digests of both approved file bytes and performs the usual authorized update and cache invalidation. The pinned evidence comes from the successful [initialization run](https://github.com/findmydoc-platform/ui-copy/actions/runs/48852330343) and its [locked exporter](https://github.com/findmydoc-platform/ui-copy/tree/f6ffabe964e1448696a51c04d2bc5c9db00e2402). For new initializations, Preview records the exact signed commit and file digests before activating the first catalog. It also records the originating pull request when the initializer submits it. The release workflow verifies the original merged pull request against the recorded commit, including for older signed initializers that sent no PR number. Preview preserves the proof at the first replacement. Production activation and rollback use exact team review receipts.

## Verify ordinary requests

Open the German reset request page in an ordinary session. Compare the default button label in the server response and the hydrated form with the approved German text. Repeat the response-time and byte measurements on the same Website build with a warm cache. Record the environment, Website revision, catalog commit and results with the [pilot evidence](https://github.com/findmydoc-platform/website/issues/2533). The [engineering specification](https://github.com/findmydoc-platform/website/issues/2531) defines the wider rollout checks.
