# Website features and integrations

See [Website architecture](./architecture/README.md) for the application boundaries and
[Payload configuration](../src/payload.config.ts) for registered collections, globals, and endpoints. The
[plugin configuration](../src/plugins/index.ts) owns SEO metadata, redirects, the form builder, and storage wiring. For the public UI, see the
[animation stack](./frontend/animations.md) and [media relation resolution](./frontend/media-relation-resolution.md).

## Runtime modes

The same Website runs with local, hybrid, or hosted infrastructure. Payload owns media metadata and its S3 adapter
stores the bytes. Local and hybrid development use S3Mock. [Storage modes](./integrations/storage.md#runtime-modes-local--hybrid--cloud) ·
[Database connection policy](./engineering/database-runtime-connections.md)

## Form systems

| Purpose | Owning boundary |
| --- | --- |
| Sign-in, registration, and password reset | [Auth routes](../src/app/api/auth) coordinate Supabase identity and Payload principals. |
| Editorial and marketing forms | [Form Bridge](../src/app/api/form-bridge) resolves Payload forms by their unique slug and forwards submissions to Payload without changing identities. |
| Clinic-profile contact requests | The [clinic contact endpoint](../src/app/api/clinic-contact-requests/route.ts) stores a private, unsent preparation after the visitor authorizes account creation and later submission. A [verified patient handoff](./security/auth-actions.md#prepared-inquiry-handoff) submits the inquiry to the clinic. |

## Public clinic profiles

A valid pair links an active doctor to an active offer for a live catalogue treatment at the same clinic.
At an approved clinic, only doctors and offers with at least one such pair appear in public directories,
counts, detail links and inquiry choices. The overview previews up to four eligible offers, prioritizing
different specialties. The full directory includes every eligible offer.

[Public approval](../src/collections/clinics/validateApproval.ts) requires a complete address, the internal
primary contact and at least one clinic language. On entry into approved status, the Website also checks
opening hours for the whole week, at least one published clinic image in the profile gallery and a valid pair.
Staff must establish a replacement before [removing the last pair](./integrations/clinic-dashboard-api.md#removing-an-assignment-or-deactivating-an-entry).

Publishing a Dashboard profile draft updates profile fields without granting public approval. Visitors see
published facilities, accessibility, arrival and transfer details where supplied. Languages for coordination,
written plans and interpretation are separate from clinic and doctor languages. Eligible offers show saved
clinic-specific details and a non-binding EUR estimate for a typical case, including zero, after cache refresh.
Offer edits need no profile publication.

Patients can switch between matching entries and the full directory. Changing the treatment clears an
incompatible doctor preference and explains why. The [inquiry handoff](./security/auth-actions.md#prepared-inquiry-handoff)
checks the selection again. Doctor and treatment filters in the review directory cover all published reviews,
including later pages. Links to doctors and offers depend on their current public visibility.

The [inquiry browser fixture](../scripts/inquiry-preparation-browser-fixture.ts) starts with an approved
clinic and a valid pair. Its additional treatment uses the [pair helper](../tests/fixtures/clinicPair.ts)
to assign the new offer to the clinic's active doctor before activating the offer.

For the joint Website and Dashboard rollout, verify that the environment's [active catalogue](./adrs/044-adr-website-runtime-product-ui-copy.md)
supports the German and English keys and placeholders in the Website's `@findmydoc-platform/ui-copy` 1.6.0 dependency.

## Editorial content

The [Page](../src/collections/Pages/index.ts) and [Post](../src/collections/Posts/index.ts) definitions own the editing
and preview configuration. The [preview path builder](../src/utilities/generatePreviewPath.ts) carries the selected
locale. Public readers see published content. Draft and live preview use the private read path. Publish and delete
hooks attempt on-demand cache invalidation through the [cache revalidation runtime](./engineering/cache-revalidation-runtime.md).

German is the default public language. Pages and posts publish independently per locale under [ADR 038](./adrs/038-adr-native-payload-locale-publication.md).
Public detail reads request the URL language without content fallback. Published translations have their own canonical
URLs. A migrated English post keeps its original unprefixed URL as canonical and in the sitemap until German
publication, provided the path remains available. If a published German post occupies that path, the English post
uses its `/en` URL in both places.
See [content data access](./frontend/content-data-access.md) for the transition.

The [landing-page global](../src/globals/LandingPages) supplies the homepage and clinic-partner landing content. The
[baseline seed](./seeding.md) supplies its initial text and media references. In Full mode, missing required content on either page fails visibly so static or Storybook content cannot hide an incomplete CMS or seed. [Why the fallback was removed](https://github.com/findmydoc-platform/website/pull/1307#management-summary)

### AI image disclosure

The [Payload plugin configuration](../src/plugins/index.ts) enables disclosure fields on `platformContentMedia`.
Editors record an image's origin and its public disclosure separately. Embedded C2PA evidence can suggest an origin.
Replacing the file reevaluates that suggestion and preserves the editor's choices. Missing or inconclusive evidence
leaves the suggestion blank. Only the editor's disclosure choice controls the public badge.

The badge follows the media record across public editorial images, including blog cards, article media, title images,
and editorial content blocks. It shows black “AI” text on a translucent white background. Hovering, focusing the
button or opening the explanation expands the badge. An empty disclosure field leaves the image unlabelled.

Platform staff can open **AI image disclosure** next to editorial media under **Content & Media** in Payload.
They can set a position for desktop and mobile and inspect both in an expandable example preview.
Each setting can use the automatic position, any of the four image corners, or the area directly below the image.
The background opacity slider applies to both devices and all locales. It defaults to 50% and accepts whole percentages
up to 100%. The preview shows the selected opacity before saving.
Automatic placement keeps compact images clear on mobile and places the badge on title images. Editors can also
keep the full label visible on an individual image. Title images and images with that requirement use an on-image
position when the settings specify below the image. Platform staff can edit explanations and optional additional
information for each label and language. The badge uses the built-in explanation when the custom explanation is empty.
[Plugin setup](./setup.md#adopt-an-ai-image-disclosure-plugin-release)

## Temporary Landing Mode

PostHog's server-side `temporary-landing-mode` flag chooses Full or Holding. An unavailable flag evaluation uses
`PUBLIC_SITE_FALLBACK_MODE`. Public discovery uses the host-wide decision. The [PostHog guide](./integrations/posthog.md#holding-mode-flag)
covers targeting, consent, and propagation. The [discovery strategy](./public-discovery-strategy.md#public-surfaces)
covers what remains public and indexable.

For a full launch, coordinate the Production fallback `full` with an evaluated `false` flag. For rollback, set the
flag to `true` and the fallback to `holding`. The frontend template reads the resolved mode for each request,
including navigations that reuse the root layout. Platform sessions keep normal access. While Holding is active for
other visitors, [the proxy](../src/proxy.ts) returns `404` for paths blocked by the
[Holding access policy](../src/features/temporaryLandingMode/index.ts).

## Preview Access Policy

Vercel Authentication with Standard Protection guards Preview. The Website's
[server runtime policy](../src/features/runtimePolicy/core.ts) resolves Preview from `VERCEL_ENV` first and
`DEPLOYMENT_ENVIRONMENT` second. Set `DEPLOYMENT_ENVIRONMENT` for non-Vercel Preview or Production. Request
hostnames and `NODE_ENV` do not select either hosted environment.

Preview applies search-index protection. MCP and the Clinic Dashboard API retain their endpoint-owned machine
authentication. Form Bridge forwards request credentials only to validated same-origin Payload calls.
[Local Preview setup](./setup.md#run-local-dev-in-preview-runtime) ·
[Runtime admin recovery](./security/authentication-system.md#runtime-admin-recovery)

## Public discovery and monitoring

Use the [public discovery strategy](./public-discovery-strategy.md) for canonical URLs, site modes, sitemap and
`llms.txt` availability, and crawler logging. [Monitoring and error handling](./monitoring-and-error-logic.md)
covers production logs, PostHog error tracking, and deployment signals.
