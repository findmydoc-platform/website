# Collection permission matrix

Use the [generated matrix](./permission-matrix.generated.md) for collection-level create, read, update, delete, Admin,
and version access expectations. Its source is the [permission matrix configuration](../../src/security/permission-matrix.config.ts).
[Collection access and hooks](../../src/collections) enforce access alongside the [shared access helpers](../../src/access).
An Admin entry describes expected administrative access or authority. It does not imply a separate Payload
`access.admin` handler.

## Authorization boundaries

- Platform staff roles and clinic staff eligibility come from the current Payload principal. An operator or user's
  role, clinic, account state, field access, and record ownership can narrow an operation shown in the matrix.
  [Authentication and integrity](./authentication-system.md#authorization-and-integrity)
- Patients can edit their own profile. The [patient field rules](../../src/collections/Patients/index.ts)
  reserve updates to `email` and `supabaseUserId` for platform staff. Trusted server-side
  [patient provisioning](./supabase-provisioning.md#patient-provisioning) can still bind the verified identity.
- A staff member's active local or group assignment limits current clinic scope. Invitation and participation evidence
  can enable private Dashboard access independently of public clinic publication.
  [Staff assignments](./clinic-staff-assignments.md) · [Clinic participation](./clinic-participation.md)
- Domain operations can require tighter checks than generic collection access. The Website owns the request contracts
  for Dashboard writes, review history, and private AuthAction commands.
  [Clinic Dashboard API](../integrations/clinic-dashboard-api.md) · [Review access and audit](../review-modification-process.md) ·
  [Auth actions](./auth-actions.md)
- Only current platform administrators can [reconcile historical review ratings](../review-modification-process.md#reconcile-historical-ratings).
  The command calculates values from public reviews. Ordinary users and staff cannot edit a computed rating directly.
- MCP onboarding applications keep their intake, decision, and links under the onboarding workflow. Hooks reject
  direct changes to those fields and prevent deletion of the application. Hooks also protect the pending first staff
  account and the clinic's first contact. While an application is submitted, the linked clinic cannot be trashed or
  permanently deleted through Payload Admin or native APIs. Authorized staff can still edit the clinic profile and
  manage publication in Payload Admin. [Clinic onboarding](../integrations/mcp.md#clinic-onboarding)
- The [`uiCopyDelivery` Global](../../src/globals/UiCopyDelivery/config.ts) is outside the collection matrix.
  It denies ordinary reads and updates, including those by platform admins. It has no REST or GraphQL endpoints.
  The Website loader reads the active reference server-side. Only the [authorized ui-copy workflow](../frontend/runtime-product-ui-copy.md#one-time-initialization)
  can request the initial write through a separate Payload endpoint in Website Preview.
- Public Page and Post reads require publication in the requested locale and return only that locale.
  Platform staff can read drafts and version history.
- The `aiImageDisclosureSettings` global contains the public explanations for AI image labels. Anyone can read
  the settings. Platform staff can edit the text for each Website locale.
- A media file request and a media document read are different operations. File delivery follows the collection's
  publication and ownership rules. [Media access and storage](../integrations/storage.md)
- Editorial image uploads through MCP require the key's image upload grant and the current staff member's
  `platformContentMedia` create permission. [Editorial image upload](../integrations/mcp.md#editorial-image-upload)
- The personal Product UI Copy preview checks the current administrator or content manager role and the author’s
  draft and session. The team preview checks the administrator or content manager role on each render. Only the pinned
  GitHub Actions job can submit a fixed review. [Team Copy review](../frontend/runtime-product-ui-copy.md#team-copy-review)
- `POST /api/internal/transactional-email/preview-recipients` requires the dedicated `PREVIEW_EMAIL_STATUS_SECRET`
  bearer credential on each Preview request. Patient, clinic staff and platform staff sessions grant no access.
  This private, read-only operation checks membership or compares sets. It cannot change approvals or start delivery.
  Vercel permissions govern [Preview recipient configuration](../engineering/transactional-email-lettermint-delivery-edge.md#preview-recipient-allowlist).

A collection with `trash: true` uses Payload's native soft delete. The collection configuration determines where
Trash is available. [Payload collection options](https://payloadcms.com/docs/configuration/collections#options)

## Maintenance

Update the matrix configuration and the matching test in [the collection access-matrix suite](../../tests/unit/access-matrix)
when adding or changing a collection's access rules. Each collection has a `<slug>.permission.test.ts` file.

- `pnpm matrix:derive` updates the checked-in Markdown table.
- `pnpm matrix:derive json` writes `tmp/permission-matrix.json` for verification.
- `pnpm matrix:verify` checks collection coverage and matching permission test files.
