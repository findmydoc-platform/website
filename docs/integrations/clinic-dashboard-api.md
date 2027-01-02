# Clinic Dashboard Application and API Architecture

> **Canonical decision:**
> [ADR 026](https://github.com/findmydoc-platform/platform-architecture/blob/main/decisions/026-adr-standalone-clinic-dashboard-bff-architecture.md) (GitHub access required)
>
> **Paired Dashboard architecture:**
> [Clinic Dashboard authentication and BFF architecture](https://github.com/findmydoc-platform/clinic-dashboard/blob/main/docs/authentication-and-bff.md)
>
> **Repository responsibility:** This repository owns Payload authentication, authorization, business endpoints, and
> DTO contracts. The Clinic Dashboard repository owns its BFF, session cookies, Route Handlers, React Server Component
> data layer, and user-facing error states.
>
> **Synchronization rule:** Shared routes, DTOs, error semantics, environment assumptions, and security controls must
> be updated in both architecture documents within the same implementation change. Neither repository may infer a new
> cross-repository contract from runtime code alone.

## Runtime Status and Scope

This document records the approved server-to-server integration contract for the standalone Clinic Dashboard. It is
durable architecture documentation, not an execution plan. The contract does not add browser access to Payload,
Payload CORS origins, a Dashboard database, service-role credentials, public cache behavior, or clinic login UI to the
website.

Website owns bootstrap and business authorization. The Dashboard owns its [session and BFF](https://github.com/findmydoc-platform/clinic-dashboard/blob/main/docs/authentication-and-bff.md). Verify rollout by capability and environment.

The [notification contract](../architecture/clinic-notifications-v1.md) covers seven producers, personal read receipts,
continuation pages and independent cleanup. Capture defaults to inactive. Negotiating `clinic-notifications-v1`
does not enable it. The bounded Production checks on 2026-10-24 covered expiry and cleanup on v0.50.5 and group-manager
and personal appeal access on v0.50.6. They establish neither Preview readiness nor the state of later deployments.

The personal notification feed reads the current union of eligible clinics for the principal's local or group
assignment. Each occurrence or patient-message presentation includes one strict `clinic: { id, name }` attribution
with its current clinic name. Notifications and explicit receipt selections remain personal at
`/api/clinic-dashboard/notifications` and `/read`; they never use an active-clinic URL. Signed continuations bind
principal, view and contract version while each request rereads current eligibility. Both routes require the existing
notification contract header plus `X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1`, with both headers in `Vary`.
An eligible person with no clinics receives an empty feed and zero count; receipt commands reject complete clinic
access loss. The closed notification contract defines full grouping, limits, visibility and atomic receipt semantics.

Dashboard record URLs use `/clinics/:clinicId?section=messages&inquiry=:id` and
`/clinics/:clinicId?section=reviews&review=:id`. These validated internal return targets carry routing intent through
login, never authority. Direct links and notification opening use the same editor departure gate as a manual clinic
switch. The ordinary exact detail read rechecks the current principal, clinic scope and record ownership independently
of list filters or pagination. Missing or foreign records do not select a replacement. Fetching details creates no
receipt: only the Dashboard's committed exact display permits a separate existing personal receipt command with the
original fixed selection. That command rechecks current eligibility and retains atomic, expiry and unknown-outcome
semantics. Optional anchors use the normal permitted detail projection without additional history reads.

The [notification contract](../architecture/clinic-notifications-v1.md) defines acknowledgement eligibility at the final
atomic server decision immediately before the native commit call. A decision before expiry may finish committing
afterward; logical feed/count/group expiry remains exact at ninety days. This user-approved boundary does not claim
a physical commit-time guarantee or hosted activation.

## Boundary and Ownership

| Concern | Website and Payload | Clinic Dashboard |
| --- | --- | --- |
| Identity validation | Validate the Supabase access token against the matching environment. | Complete server-side password login or explicitly confirmed TokenHash invite/recovery, then store and refresh the user session in host-bound `HttpOnly` cookies. |
| Current principal | Resolve `clinicStaff`, status, clinic assignment, and access on every request. | Treat the returned principal and capabilities as authoritative for the current request only. |
| Business authorization | Enforce collection and endpoint permissions; derive clinic and actor from the principal. | Never send an authoritative clinic, role, or actor value. |
| Browser API | Not exposed to the Dashboard browser. | Expose capability-specific, same-origin Route Handlers. |
| Server rendering | Provide typed Payload REST and custom endpoint contracts. | Read through a server-only Payload client directly from React Server Components. |
| Persistence | Remain the sole business-data persistence boundary. | Own no database or durable business cache. |

## Personal group invitation and activation

An authorized Website back-office operator opens an existing Clinic Group and uses **Invite a personal group
manager**. The control sends `POST /api/clinicGroups/:id/personal-invitation` with only `email`, `firstName`, and
`lastName`. The persisted admin/support role authorizes the operation. This native Admin command is not a Dashboard
browser API and does not confer Payload Admin access.

Website reserves one pending personal principal and immutable operator/group origin before any provider effect.
Repeated preparation reconciles that same onboarding identity; an unknown provider result remains unconfirmed and
retryable. Existing local staff, reassignment, reactivation, revocation, and offboarding use their separate workflows.
An approved synchronized group assignment grants no Dashboard access before trusted personal activation.

Delivery uses the existing Website-owned `clinic-invitation` Auth action, signed cross-app protocol, replay handling,
password-completion claim, and environment activation registry. Preparation does not activate delivery. An inactive
environment returns an explicit inactive-delivery result to the operator; no direct provider invitation bypass exists.
The existing Dashboard confirmation/password journey clears its completion grant and returns to login. A subsequent
login obtains a fresh `clinic-scope-v1` bootstrap. Current eligible group clinics open through that response; an empty
set stays on the restricted workspace. Neither the invitation nor a bootstrap snapshot supplies a later grant.

The client-handled login, reset-request, and password-completion forms declare native POST submission so inputs do
not enter navigation URLs before hydration. Hydrated requests retain the established JSON, origin, CSRF, session,
and signed Auth protocol behavior.

Website records `group-initial-password` evidence only after the completed identity-bound action and a fresh
server-verified password event. The immutable proof binds principal, subject, original group, and Auth action; it
contains no clinic-origin claim. The same protected update establishes `identity-v1` readiness. Current approval,
identity synchronization, original invitation binding, and assignment are checked again before persistence. Existing
clinic-origin completion evidence and its guards retain their established semantics.

## Payload Bootstrap Contract

The initial focused endpoint is `GET /api/clinic-dashboard/bootstrap`. Payload registers it through its standard custom
endpoint conventions; its stable semantic contract is fixed here.

Bootstrap requires exactly `X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1`. Missing, empty, unknown,
mixed, or coalesced duplicate values return `400 CLINIC_DASHBOARD_INVALID_CONTRACT`. This Greenfield contract has
no historical single-clinic response projection. The BFF owns negotiation; the browser does not call Payload.

`X-Findmydoc-Clinic-Dashboard-Contract` remains a separate inquiry-domain contract with its existing
`inquiry-communication-v1` and `inquiry-communication-v2` values. It does not select the bootstrap shape or grant
group access to unconverted domain routes. Notification support negotiation also retains its existing meaning.

Every bootstrap request independently validates the personal Bearer token and binds its subject to the resolved
`clinicStaff` principal. Payload reads current personal activation, approval, assignment, group existence and clinic
participation. Local assignments grant their current clinic; group assignments derive the current group clinic set.
An approved person with no eligible clinic receives a successful bootstrap with an empty `clinics` array. Ineligible
persons receive `403` without clinic data. Invalid identity returns `401`; unavailable identity or source reads return
sanitized `503` responses.

Active-workspace recovery consumes these existing source contracts. A clinic assignment replacement, revocation or group
membership change takes effect on the next scoped operation; stale identity or bootstrap claims cannot authorize it. The
Dashboard then reads a new personal bootstrap and offers only current eligible choices. A scoped `403` preserves the valid personal session. If the new bootstrap returns an approved empty set, the Dashboard restricts the workspace and preserves the session. Source outages remain distinct from confirmed denial. Recovery introduces no
new source endpoint, stored draft transport, revocation channel, age policy or public-cache invalidation.


```ts
type ClinicDashboardCapability =
  | 'clinic-profile:view'
  | 'clinic-profile:edit'
  | 'clinic-treatments:view'
  | 'clinic-treatments:edit'
  | 'clinic-gallery:view'
  | 'clinic-gallery:edit'
  | 'clinic-inquiries:view'
  | 'clinic-inquiries:edit'

type ClinicScopeBootstrapDTO = {
  schemaVersion: 'clinic-scope-v1'
  principal: { id: string; displayName: string; email: string }
  status: 'approved'
  clinics: Array<{ id: string; name: string; capabilities: ClinicDashboardCapability[] }>
}
```

Clinics are sorted by display name, then stable ID, using the English collation. Each entry projects the eight
closed capabilities in the order above. These capabilities describe existing profile, treatment, gallery and inquiry
operations; they do not introduce doctor, review, notification, reporting or export capability strings. Each domain
still enforces its own source and operation authorization. Unconverted unscoped domain authorization remains local
and fails closed for group managers.

`status: approved` describes personal Dashboard eligibility, not public clinic publication. The DTO omits Supabase
identifiers, tokens, internal roles, account evidence, Payload timestamps and unrelated fields. Private activation
contracts remain documented in [clinic participation](../security/clinic-participation.md).

Endpoint responses use `Cache-Control: private, no-store`, `Pragma: no-cache`, `Expires: 0`, and
`Vary: Authorization, X-Findmydoc-Clinic-Dashboard-Contract, X-Findmydoc-Clinic-Scope-Contract`. A database outage can
also stop Payload initialization before dispatch. That response is private and uncached. The Dashboard BFF varies its
own bootstrap response on `Cookie`. A selected path grants no permission. Each request checks current access.

## Clinic Dashboard reporting contract

[ADR 040](../adrs/040-adr-four-count-clinic-dashboard-reporting.md) defines the active four-count contract.
`GET /api/clinic-dashboard/clinics/:clinicId/reporting` requires both
`X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1` and
`X-Findmydoc-Reporting-Contract: clinic-dashboard-reporting-v3`.
Missing, V1, V2 or unknown reporting versions return private `400 CLINIC_DASHBOARD_INVALID_CONTRACT`.

Every request validates the personal Bearer identity and authorizes its positive integer clinic target against current
local or group assignment and participation. The selected path grants no permission. Every source read uses that
clinic alone. The request cannot choose role, source, timezone, cache policy or analytics identity.
The sole query parameter is exactly one `periodDays` value of `7`, `30` or `90`.
Missing, repeated, malformed or additional parameters return `400 CLINIC_DASHBOARD_REPORTING_INVALID_INPUT`
with `Reporting period must be 7, 30, or 90 days.`.

Every success and error response uses `Cache-Control: private, no-store`, `Pragma: no-cache`, `Expires: 0`, and
`Vary: Authorization, X-Findmydoc-Clinic-Scope-Contract, X-Findmydoc-Reporting-Contract`.
The route remains private-live with `no-public-impact`. It adds no cache, tags or revalidation.
Authentication failures return `401 CLINIC_DASHBOARD_UNAUTHORIZED` with `Authentication is required.`.
Unavailable access returns `403 CLINIC_DASHBOARD_ACCESS_DENIED` with `Reporting access is not available.`.
Authorization/source bootstrap failures return `503 CLINIC_DASHBOARD_TEMPORARILY_UNAVAILABLE`
with `Reporting is temporarily unavailable.`.

The complete response uses Istanbul calendar boundaries. `asOf` equals `period.to`; UTC ISO-8601 instants include
exactly three fractional digits. The comparison is the preceding local calendar block with the same number of days
and equivalent local clock boundary.

```ts
type SourceState = 'available' | 'source_unavailable' | 'partial_coverage'
type CountMetric<Source extends 'payload' | 'posthog'> = {
  source: Source
  current: { value: number | null; state: SourceState }
  comparison: {
    value: number | null
    state: SourceState
    absoluteDelta: number | null
    relativeDeltaPercent: number | null
  }
}
type ClinicDashboardReportingV3 = {
  schemaVersion: 'clinic-dashboard-reporting-v3'
  asOf: string
  timezone: 'Europe/Istanbul'
  period: { days: 7 | 30 | 90; from: string; to: string }
  comparisonPeriod: { days: 7 | 30 | 90; from: string; to: string }
  metrics: {
    impressions: CountMetric<'posthog'>
    profileViews: CountMetric<'posthog'>
    uniqueVisitors: CountMetric<'posthog'>
    inquiries: CountMetric<'payload'>
    reviews: {
      source: 'payload'
      count: { source: 'payload'; value: number | null; state: SourceState; comparison: null }
      average: { source: 'payload'; value: number | null; state: SourceState | 'no_reviews'; comparison: null }
    }
  }
}
```

Profile Views counts every matching `clinic_profile_viewed` event. Unique Visitors counts distinct nonempty existing
consent-controlled browser `distinct_id` values among those events, per clinic/window. Impressions counts `clinic_search_result_viewed`. Browser/device changes and
cleared storage can count a visitor again. Visitors without analytics consent are outside this population. No individual
identities leave the adapter. Patient, inquiry and session identifiers do not substitute for browser recognition.

Retention and verified capture start must cover each metric and each window. Unknown capture starts yield
`partial_coverage`, never historical zero. Missing recognition makes the affected visitor count partial while event counts
remain independent. `available` with no matching events is `0`; other states carry `null`. Comparisons require two
available values. Relative change with a zero comparison is `null`. Review averages use `no_reviews` when the available
current count is zero. Reviews are current snapshots without period comparisons.

Payload counts stored nonspam inquiries by creation time for `submitted`, `in_review`, `contacted` and `closed`.
Inquiry persistence, idempotency, audit, notifications and authentication do not depend on analytics. Submission carries
no browser analytics identifier. Both create HTTP boundaries discard the legacy `session_id` field before strict
domain validation; unrelated extra fields remain invalid. Neither commands nor persistence receive that identifier.
Published profile progress, tasks and preview belong to the separate profile capability.

One consolidated PostHog query covers both windows within a three-second total budget, without retries, shared cache
or stale fallback. Metric-source failures remain null states in an authorized `200` response. Payload inquiry counts and
review snapshots remain available during an analytics outage. Source tests do not prove deployed PostHog ingestion,
configuration or coverage.

The V3 cutover replaces V2 directly in both applications. A mismatched deployment pair fails closed; no legacy
response is synthesized. Deploy Website before Dashboard and roll back both to a matching pair if needed.
The form-side `clinic_inquiry_started` capture remains consent-controlled and is not queried by clinic reporting.


## Clinic Profile Draft Contract

The profile capability uses five custom Payload endpoints:

| Method and route | Result |
| --- | --- |
| `GET /api/clinic-dashboard/clinics/:clinicId/profile` | Returns the current published profile, the optional active draft, and safe Türkiye city options. |
| `POST /api/clinic-dashboard/clinics/:clinicId/profile/draft` | Creates the authorized target clinic's active draft from the current published profile after a published-revision check. |
| `PUT /api/clinic-dashboard/clinics/:clinicId/profile/draft` | Replaces the authorized target clinic's active draft after published- and draft-revision checks. |
| `POST /api/clinic-dashboard/clinics/:clinicId/profile/draft/discard` | Deletes the authorized target clinic's active draft after a draft-revision check. |
| `POST /api/clinic-dashboard/clinics/:clinicId/profile/publish` | Atomically applies the draft-owned fields to the public clinic, deletes the draft, and triggers the established clinic revalidation plan. |

Every request requires `X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1` and an explicit clinic path target.
Website repeats current principal, local or group assignment, clinic participation and operation authorization.
The path selects a target; it does not grant access. The stored draft clinic is immutable and must match the target.
Payload stores at most one active `clinicProfileDrafts` record per clinic.

The profile command's existing native transaction owns the clinic/staff authorization barrier, revision checks,
business writes and final current authorization through commit. Direct native draft writers use the same source
barrier and stored ownership checks. Draft operations do not invalidate public output. Successful publication keeps
the existing Website-owned post-commit clinic revalidation plan. Profile writes do not retry automatically.

Draft creation accepts only `{ expectedPublishedRevision }`. The server copies the current published name,
description, public postal address, supported languages, opening hours and visit information into revision `1`. Callers cannot supply
initial field values or a clinic ID in the request body. Draft updates require the complete draft-owned field set plus
`expectedPublishedRevision` and `expectedDraftRevision`.

The response contract is:

```ts
type ClinicProfileSnapshotDTO = {
  availableCities: Array<{ id: string; name: string }>
  draft?: ClinicProfileSourceFieldsDTO & {
    basePublishedRevision: number
    revision: number
  }
  published: ClinicProfileSourceFieldsDTO & {
    revision: number
  }
}

type ClinicProfileSourceFieldsDTO = {
  address: {
    city?: { id: string; name: string }
    country: { code: "TR"; name: "Türkiye" }
    houseNumber: string
    street: string
    zipCode: string
  }
  descriptionText: string
  name: string
  visitInformation?: {
    arrival?: {
      airportTransfer: boolean
      airportTravelMinutes?: number
      directions?: string
      transferConditions?: string
    }
    internationalCare?: {
      coordinationLanguages: ClinicProfileSourceFieldsDTO["supportedLanguages"]
      writtenPlanLanguages: ClinicProfileSourceFieldsDTO["supportedLanguages"]
      interpretationAvailable: boolean
      interpretationLanguages: ClinicProfileSourceFieldsDTO["supportedLanguages"]
      supportNotes?: string
    }
    facilities?: {
      attributes: Array<"wifi" | "privateRooms" | "companions">
      accessibility: Array<"stepFreeEntrance" | "lift" | "accessibleToilet">
      inpatientBeds?: number
    }
  }
  openingHours?: Record<
    "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday",
    { closesAt: string; isClosed: boolean; opensAt: string }
  >
  supportedLanguages: Array<
    | "german"
    | "english"
    | "french"
    | "spanish"
    | "italian"
    | "turkish"
    | "russian"
    | "arabic"
    | "chinese"
    | "japanese"
    | "korean"
    | "portuguese"
  >
}
```

Draft updates carry `expectedDraftRevision: number` and `expectedPublishedRevision: number`. Discard carries
`expectedDraftRevision`; publish carries both expected revisions. A changed published profile, changed active draft,
or stale draft base returns `409 CLINIC_PROFILE_CONFLICT`. A missing draft returns
`404 CLINIC_PROFILE_DRAFT_NOT_FOUND`. Structurally invalid input returns `400 CLINIC_PROFILE_INVALID_INPUT`; a
structurally valid but business-incomplete draft remains saveable and returns the same code with `422` only when
publication is attempted.

The Dashboard sends `X-Findmydoc-Clinic-Profile-Contract: clinic-profile-v2` on all five profile operations.
The response varies on this header. Without it, the API omits visit information from both snapshots and rejects
visit fields in a save command. Unknown versions return 400. Omission preserves stored visit information.
A supplied `visitInformation` replaces its contents. Send `{}` to clear the group. Both facility lists accept
distinct values independently. Bed counts and airport travel times are optional nonnegative integers, including zero.
Each support language list uses distinct values from the same vocabulary as clinic languages. The lists are
independent of the clinic and doctor language selections. Directions, transfer conditions and support notes
are plain text with up to 1,000 characters each. Both locales display the clinic's own text.

When a client omits the profile contract header, it can publish or discard only if the stored draft and
the public clinic have the same visit information. Empty groups and reordered facility or language selections count
as unchanged. The provider checks this inside the authorized transaction. A mismatch returns
`409 CLINIC_PROFILE_CONFLICT` and leaves both revisions and public caches untouched. A v2 client can still
review and publish or discard the draft.

Deploy the additive storage and Website provider before the Dashboard consumer. The `clinics` and
`clinic_profile_drafts` tables each gain a nullable `visit_information_facilities_inpatient_beds` column and
two ordered child tables with the suffixes `_facilities` and `_accessibility`. For arrival and support each
table gains six more nullable columns, four under `visit_information_arrival_` and two under
`visit_information_international_care_`. Three ordered child tables per owner use the suffixes
`_coordination`, `_written_plans` and `_interpretation`. Existing records need no backfill.
Roll back the Dashboard first and retain the additive storage.

Before reverting the Website provider to a version that cannot read visit information, identify active
drafts with visit changes and block publish and discard requests for them. The old provider cannot enforce
the comparison. Keep these drafts in storage until the v2 provider and Dashboard are available again.
If individual drafts cannot be isolated, pause both operations during the rollback.

The draft owns only clinic name, description, public address, supported languages, opening hours and visit information. Coordinates,
gallery entries, doctors, treatments, contact fields, trust state, and every other clinic field remain outside the
draft and publish mutation. An unchanged description keeps its stored rich-text document exactly; deliberately changed
plain text is stored as canonical rich-text paragraphs.

Draft read, create, update, and discard do not mutate `clinics` and do not trigger public revalidation. Publish checks
and writes the clinic plus draft deletion in one database transaction. It then dispatches the existing clinic-surface
revalidation event after commit.

The public clinic detail loader reads visit information from the published clinic. It caches the structured choices
with the clinic detail source and formats the selected values in German or English after the cache read.
The profile hides empty rows and omits the facilities panel when the clinic provides no details. A clinic can
publish accessibility information independently of Wi-Fi, rooms and companion arrangements.
The location panel shows travel time, transfer conditions when transfer is offered, and directions.
These details remain available without map consent. The language panel separates clinic languages from
coordination, written plans, interpretation and patient support notes. Doctor languages stay on doctor profiles.

## Doctor treatment assignments

`GET /api/clinic-dashboard/clinics/:clinicId/doctor-treatments` returns the selected clinic's assignments,
including inactive doctors and offers. `POST` on the same path adds offers to one doctor. Both operations
require `X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1` and a current staff assignment to the selected
clinic. GET requires `clinic-treatments:view` and POST requires `clinic-treatments:edit`. Responses are private
and uncached. Neither operation accepts a query string.

A POST body contains a doctor ID and one to 100 offers. Each offer requires an explicit specialization level
of `general_practice`, `specialist` or `sub_specialist`.

```json
{
  "doctorId": "14",
  "assignments": [{ "offeringId": "31", "specializationLevel": "specialist" }]
}
```

Both operations return `{ clinicId, assignments }`. Each assignment contains `id`, `doctorId`, `offeringId`
and `specializationLevel`. IDs are decimal strings. The POST response includes all saved links for this doctor.
The client sends the clinic offer ID. The server resolves its catalogue treatment and stores the existing
`doctortreatments` relation under the clinic's authorization lock. An invalid doctor or offer, including an
offer from another clinic in the same group, rejects the batch with 404. Missing fields or unsupported keys
return 400. Lost access returns 403.

Repeated and omitted offers keep their existing assignments and levels. Adding a link leaves both publication
settings unchanged. After commit, doctor, assignment and offer changes refresh the clinic detail pages
in both languages and the listing and comparison cache.

New doctors and offers start inactive. Assign a saved doctor to a saved offer at the same clinic before
activating either one. The other side may still be inactive. Both PATCH endpoints return HTTP 422 with
`error.code` set to `ASSIGNMENT_REQUIRED` when the assignment is missing. This also applies to older
clients. The rejected request leaves all fields unchanged, including any price in the same request.
Refresh stale revisions before retrying.

Patients can see a doctor or offer only through a live assignment between an active doctor and an active
offer for a live catalogue treatment at the same approved clinic. Each public link must satisfy that rule.
The doctor default applies only to new records. Existing activation settings stay unchanged.

### Removing an assignment or deactivating an entry

Send `POST /api/clinic-dashboard/clinics/:clinicId/doctor-treatments/change` with the scope header,
`X-Findmydoc-Clinic-Pairs-Contract: clinic-pairs-v1` and the staff Bearer token. Each action requires
`clinic-treatments:edit`. The endpoint accepts no query parameters. Save profile fields and prices separately.

The JSON body has one `change` and an optional `confirmation`. IDs are positive decimal strings.
Use the offer ID and the ISO revision returned by the clinic treatment snapshot.

```ts
type Change =
  | { kind: 'unlink'; assignmentId: string; doctorId: string; offeringId: string }
  | { kind: 'deactivateDoctor'; doctorId: string }
  | { kind: 'deactivateOffer'; offeringId: string; expectedRevision: string }
```

A change that needs no additional deactivations returns HTTP 200 with `{ clinicId, status: 'applied' }`.
Refresh the doctor and treatment lists after every success. All responses are private and uncached.

The following HTTP 409 responses leave the clinic unchanged.

| `error.code` | Required action |
| --- | --- |
| `PAIR_CONFIRMATION_REQUIRED` | Show every entry in `error.preview.affected`. Each has a `kind` of `doctor` or `offer`, an `id` and a `name`. On confirmation, repeat the change with `confirmation` set to `error.preview.revision`. Cancel locally. |
| `PAIR_CONFIRMATION_STALE` | Replace the preview and ask again, even if the new list is empty. |
| `LAST_PAIR_REQUIRED` | Assign and activate a replacement doctor and offer before removing the last active pair of a published clinic. |
| `PAIR_CONFLICT` | Refresh the target and its revision. |

In one Payload transaction, the Website locks the clinic and its authorization records, checks access again,
and reads the current assignments. Only entries losing their last active counterpart appear in the preview.
The revision binds the staff identity, clinic, operation, target and affected entries. The Website repeats the
checks when staff confirm, verifies the stored result before commit and refreshes public caches after commit.
The same confirmation applies to pending clinics. Only approved clinics must keep their last active pair.

Native writes and earlier API versions cannot trigger additional deactivations. Review those changes through
the scoped command. Remove a catalogue treatment's clinic offers before deleting it or moving it to trash.
Release the visibility rules and these write protections together.

## Clinic Treatment Contract

The treatment capability uses one focused custom Payload endpoint rather than generic collection REST:

| Method and route | Result |
| --- | --- |
| `GET /api/clinic-dashboard/clinics/:clinicId/treatments` | Returns the selected clinic's complete treatment snapshot and the central treatment catalogue. |
| `POST /api/clinic-dashboard/clinics/:clinicId/treatments` | Creates one inactive offering for an existing central treatment. |
| `PATCH /api/clinic-dashboard/clinics/:clinicId/treatments` | Updates the EUR estimate, active state and optional offer details after an optimistic revision check. |

Every request sends `X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1`, independently validates the personal Bearer
identity, and reads current Payload readiness, assignment, clinic membership and participation. The path selects one
currently eligible local/group clinic. Reads require `clinic-treatments:view`; writes require `clinic-treatments:edit`.
The path, token, selector preference and a previous bootstrap result do not grant access. The unscoped route is not
registered. Request bodies accept no clinic override or generic Payload query, depth or relationship options.

Send `X-Findmydoc-Clinic-Treatments-Contract: clinic-treatments-v2` to read or edit `offerDetails`. A request without
that header keeps the legacy response shape and cannot submit the group. Unknown or repeated versions return `400`.

```ts
type ClinicTreatmentMasterDTO = {
  descriptionText: string
  id: string
  name: string
}

type ClinicTreatmentOfferingDTO = {
  active: boolean
  id: string
  offerDetails?: {
    summary?: string
    includedServices?: string[]
    processSteps?: string[]
    duration?: string
    careCoordination?: string
    aftercare?: string
    exclusions?: string
  }
  priceEUR: number
  revision: string
  treatment: ClinicTreatmentMasterDTO
}

type ClinicTreatmentSnapshotDTO = {
  catalogue: ClinicTreatmentMasterDTO[]
  offerings: ClinicTreatmentOfferingDTO[]
}
```

Create accepts `{ treatmentId, priceEUR, offerDetails? }`. Payload assigns the authorized clinic and stores `active: false`.
Only a subsequent update can activate the offer. Update accepts
`{ offeringId, expectedRevision, priceEUR, active, offerDetails? }`. The required `priceEUR` is the clinic's non-binding
estimate for a typical case. It accepts zero and positive numbers with up to two decimal places. Omitting `offerDetails`
preserves the stored group. Sending the group replaces it in full. An empty object clears all details. Each list holds
up to 15 ordered entries. Entries and duration are single lines of up to 200 characters. Other fields allow 1,000
characters each. Text must contain at least one non-whitespace character after trimming.

`revision` is the offering's ISO `updatedAt` value. Payload finds
the offering by both ID and the original explicit clinic and compares the expected revision inside a serializable transaction.
Update serialization failures retain the existing maximum of three transaction attempts; a retry observes the newer revision and returns a conflict instead of overwriting
it. Treatment name and plain-text description remain projections of the central Treatment record and are never
writable through this endpoint.

Invalid request structure returns `400 CLINIC_TREATMENT_INVALID_INPUT`; a missing or unavailable master treatment
returns `422 CLINIC_TREATMENT_INVALID_INPUT`; a foreign or missing clinic offering returns
`404 CLINIC_TREATMENT_NOT_FOUND`; a duplicate clinic/treatment pair or stale revision returns
`409 CLINIC_TREATMENT_CONFLICT`. Authentication and temporary-service errors reuse the stable Clinic Dashboard error
codes. Every response is private-live with `Cache-Control: private, no-store`, `Pragma: no-cache`, `Expires: 0`, and
`Vary: Authorization, X-Findmydoc-Clinic-Scope-Contract, X-Findmydoc-Clinic-Treatments-Contract`. Source authorization loss returns `403`.

Both focused mutations own their complete native transaction. Create makes one attempt and preserves unknown outcomes;
update retains its existing bounded serialization owner. Each attempt starts from the caller's context so nested
aggregate hooks cannot suppress recomputation after an aborted attempt. The caller's context is restored afterward.
Clinic, current group and personal staff barriers remain held
through final source and active-session checks before commit. Direct `clinictreatments` writes use the same native
barriers and current-source checks. Clinic staff cannot move an offering to another clinic, delete it, or modify the
master catalogue. Use the [pair change command](#removing-an-assignment-or-deactivating-an-entry)
to deactivate an offer. A direct `PATCH` with `active: false` cannot confirm additional deactivations
or remove an approved clinic's last valid pair.

Cache impact is `private-live` for the scoped Dashboard endpoint and `public-cached` for existing public clinic detail
and listing comparison consumers. Focused creates and updates suppress in-transaction revalidation and dispatch the
existing related-clinic plan after commit. Existing average-price hooks, previous/current clinic identity mapping,
policy entries, canonical tags, planner owner and bounded public paths remain authoritative. This conversion adds no
public cache class, tag, surface or invalidation owner. The public clinic profile shows populated offer sections only.
Clinic text appears as entered in both languages. Labels and EUR formatting follow the visitor's locale. After commit
and revalidation, visitors see saved changes to offers that meet the [public pair rule](#doctor-treatment-assignments).
This does not require publishing a profile draft.

Apply [the offer migration](../../src/migrations/20261221_080348_clinic_offer_details.ts) before deploying the Website
provider, then update the Dashboard consumer. It adds five nullable columns and two ordered child tables to
`clinictreatments`. Existing offers need no backfill. For an application rollback, revert the Dashboard first and
leave the additive schema in place. The down migration deletes the new offer content.

The source lifecycle suite covers local/group/foreign targets, record/clinic mismatches, controlled references,
participation, missing native owners, and both business/access commit orders for assignment revocation and group
movement. Native results and the DB-backed build require the authorized test CI; authored cases alone are not passing
evidence. Profile, doctor and gallery conversions keep their own gates and acceptance evidence.

## Clinic Gallery Contract

The gallery capability uses five focused custom Payload operations:

| Method and route | Result |
| --- | --- |
| `GET /api/clinic-dashboard/clinics/:clinicId/gallery` | Returns the saved ordered gallery, its revision, and upload constraints. |
| `POST /api/clinic-dashboard/clinics/:clinicId/gallery/media` | Accepts exactly one multipart image and returns one private draft medium. |
| `PUT /api/clinic-dashboard/clinics/:clinicId/gallery` | Atomically publishes the supplied order and metadata after a revision check. |
| `POST /api/clinic-dashboard/clinics/:clinicId/gallery/discard` | Accepts private draft IDs for post-response permanent cleanup. |
| `GET /api/clinic-dashboard/clinics/:clinicId/gallery/media/:mediaId/image` | Checks current target access and stored media ownership before returning protected bytes. |

Every request requires `clinic-scope-v1`, repeats current personal bootstrap authorization, and selects the explicit
clinic path target from the resulting local or group access set. Reads require `clinic-gallery:view`; mutations
require `clinic-gallery:edit`. The target must match stored media ownership and gallery relationships. No request
accepts a storage key, bucket name, or direct object-storage credential. Clinic Staff cannot bypass this revision-protected
contract through the regular `clinicMedia` collection routes; direct collection writes are Platform-only.

```ts
type ClinicGalleryMediaDTO = {
  alt: string
  captionText?: string
  height?: number
  id: string
  status: 'draft' | 'published'
  thumbnailUrl?: string
  url: string
  width?: number
}

type ClinicGallerySnapshotDTO = {
  constraints: {
    acceptedMimeTypes: readonly string[]
    maxConcurrentUploads: 3
    maxFileBytes: number
    maxItems: 12
    maxPixels: 50_000_000
  }
  items: ClinicGalleryMediaDTO[]
  revision: number
}
```

Uploads accept JPEG, PNG, WebP, or AVIF and remain `draft` until included in a successful save. The application limit
is 4 MiB per request and the Dashboard sends no more than three independent upload requests concurrently. Payload
normalizes orientation and strips metadata before generating its registered image sizes. Returned media URLs are
absolute protected image-operation URLs. The optional `size=thumbnail` selects a stored registered size; neither
the URL nor its encrypted Dashboard token grants access. Public media URLs keep their existing behavior.

Doctor and Gallery image operations validate the stored Website origin and media path before adding deployment
access to their internal file request. They use the current Website Function's `x-vercel-oidc-token` as
`x-vercel-trusted-oidc-idp-token`, retain the application bearer and existing timeout, and reject redirects.
The incoming caller's trusted-source identity is not forwarded. OIDC Federation and the Website's effective
Trusted Sources policy must allow the Website runtime to call its own protected destination. These transport
headers do not replace clinic, doctor, or media authorization. Cache impact is `no-public-impact`; private
image responses remain uncached and existing public revalidation owners are unchanged.

The Website instance installs the bounded native upload owner from [ADR 036](../adrs/036-adr-clinic-authorization-mutation-ordering.md#bounded-native-media-initialization-retry).
Direct root `payload.create` uploads and this custom multipart handler retain native transaction ownership. At most
three total native attempts are permitted only for an attested PostgreSQL `23505` from the exact cold authorization
control initializer before upload, followed by confirmed rollback of the original owner. Each attempt retains its
original person, clinic and bytes, derives fresh request/file/data state, and reruns current access and draft quota.
The version-pinned lifecycle evidence also preserves a confirmed inner rollback through missing outer cleanup.
Borrowed or replaced owners, unrelated or caller-forged errors, upload/media effects, commit attempts and uncertain
outcomes never replay. The browser, BFF and provider do not replay an unknown submitted result. Generic REST creates
that call the native operation directly do not acquire this Local API exception. Successful media publication and
cache invalidation keep their existing hooks; private replay metadata changes no public freshness value.

Save accepts `{ expectedRevision, items: [{ mediaId, alt, captionText? }] }`; array order is public order and the first
item is the main image. A serializable transaction verifies the revision, ownership, uniqueness, maximum count, and
required alt text, publishes selected media, returns removed media to `draft`, and updates the gallery, derived
thumbnail, and profile revision together. A stale revision returns `409 CLINIC_GALLERY_CONFLICT` without partial
writes. The native transaction owns the clinic and staff authorization barrier, final current source access,
and business writes. Assignment changes and clinic membership transfers use the same barriers. Confirmed
serialization aborts retry with the original target; unknown commit outcomes do not retry.

Discard accepts `{ mediaIds }` for at most twelve own-clinic, unreferenced drafts. Save, discard, and gallery reads may
schedule one bounded post-response cleanup batch. Cleanup rechecks ownership, `draft` status, and gallery or thumbnail
references again under the native delete transaction barrier, then permanently deletes through Payload so the storage adapter removes the original
and every registered size. Cleanup failure is logged and reported without changing the successful user response; a
later gallery read may retry an abandoned draft. Only confirmed database aborts retry automatically; external object
cleanup with an unknown outcome does not repeat. Object cleanup stays outside the retryable publication transaction. The contract makes no time guarantee and defines no scheduler.
Gallery reads consider only unreferenced drafts older than 24 hours as abandoned, so a reload cannot delete a fresh
upload from an active editing session.

Stable gallery errors are `CLINIC_GALLERY_CONFLICT`, `CLINIC_GALLERY_INVALID_INPUT`,
`CLINIC_GALLERY_MEDIA_NOT_FOUND`, `CLINIC_GALLERY_UPLOAD_TOO_LARGE`,
`CLINIC_GALLERY_UNSUPPORTED_MEDIA_TYPE`, and `CLINIC_GALLERY_UNAVAILABLE`. Every response is private-live with the
standard Clinic Dashboard no-store headers. Public cache invalidation remains owned by the Website save path after
commit; metadata or order changes invalidate clinic detail, while a changed main image also invalidates listing and
sitemap surfaces.

## Inquiry communication contract

Every inquiry route selects its clinic through `:clinicId` and requires
`X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1` alongside the inquiry contract header.
Website resolves the current personal principal against that clinic and checks each stored inquiry,
message, note, draft, attachment, and moderation-case relationship. The target never supplies a grant.
Clinic command retries retain the original target. A native Payload transaction holds the shared
clinic/staff authorization barrier through the final stored-access check and business commit.
Direct native clinic writes use the same barrier independently of notification activation.
Existing contact reauthentication, lifecycle, retention, attachment quotas, and actor permissions remain in force.
Inquiry data is private and request-bound; this conversion has no public-cache impact.

The inquiry capability uses focused custom Payload endpoints. Generic REST and GraphQL access to the inquiry
aggregate, conversations, messages, internal notes, attachments, read positions, audit events, moderation cases, and
moderation events stays disabled.
Every route in this section requires exactly one negotiated inquiry contract value before it performs authorization or
domain work. Version 1 excludes the version 2-only `moderation-restricted`, `moderation-restored`, and
`legacy-closed-migrated` system events. Current Dashboard clients use version 2.

| Method and route | Result |
| --- | --- |
| `GET /api/clinic-dashboard/clinics/:clinicId/inquiries` | Returns one cursor-paginated, filtered queue for the current clinic and an opaque change cursor. |
| `GET /api/clinic-dashboard/clinics/:clinicId/inquiries/detail` | Returns one current-clinic detail projection and an opaque change cursor. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/messages` | Stores one idempotent external clinic message and any automatic `contacted` transition atomically. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/notes` | Stores one idempotent, immutable clinic-only note. |
| `PATCH /api/clinic-dashboard/clinics/:clinicId/inquiries/state` | Applies one revision-checked handling or lifecycle command. |
| `PUT /api/clinic-dashboard/clinics/:clinicId/inquiries/read-position` | Changes only the current staff member's personal read position. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/contact/reveal` | Reauthorizes and reveals raw contact values for a current-clinic spam inquiry. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/attachments/drafts` | Creates one actor- and inquiry-bound private upload draft. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/attachments/drafts/finalize` | Verifies and seals one own unused draft. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/attachments/drafts/discard` | Marks one own unused draft discarded and schedules non-blocking object cleanup. |
| `GET /api/clinic-dashboard/clinics/:clinicId/inquiries/attachments/preview` | Reauthorizes and proxies allowlisted attachment bytes for preview. |
| `GET /api/clinic-dashboard/clinics/:clinicId/inquiries/attachments/download` | Reauthorizes and proxies allowlisted attachment bytes for download. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/report` | Reports one opposite-party message, attachment, or conversation without changing visibility. |
| `POST /api/clinic-dashboard/clinics/:clinicId/inquiries/appeal` | Submits the affected clinic's single text-only appeal against an active measure. |

Every operation requires an explicit Supabase Bearer token. Payload verifies that token even when request middleware
already populated `req.user`, then requires the verified Supabase subject to equal the current `clinicStaff` identity.
A cookie-resolved principal, an invalid token, or a token for a different staff identity cannot authorize these
endpoints. Reads require `clinic-inquiries:view`; messages, notes, state changes, and attachment draft mutations require
`clinic-inquiries:edit`. Reports and appeals require `clinic-inquiries:view` and a current participant binding. The
endpoint and domain service both resolve the current clinic and actor. Request bodies and queries reject actor,
clinic, patient, Payload collection, depth, and generic filter inputs.

Contact reveal adds user-presence verification. The same Bearer token must contain a verified object-form first-factor
AMR entry no older than five minutes, and its subject must still match the current staff identity. A silent refresh and
its new `iat` value do not satisfy this check. Missing, string-only, or stale AMR returns
`INQUIRY_REAUTHENTICATION_REQUIRED`; an invalid or different-subject token returns `INQUIRY_UNAUTHORIZED`.

Queue queries accept only lifecycle, unread, handling-status, search, limit, pagination cursor, and
`knownChangeCursor` values. Search covers the inquiry ID, patient name, original request, external messages, internal
notes, and attachment file names. It does not cover contact values, file contents, or OCR output. A foreign, missing,
or no-longer-visible inquiry or attachment returns the same `INQUIRY_NOT_FOUND` response.

Queue and detail reads return an opaque `changeCursor`. Repeating the exact same query or detail read with that value
as `knownChangeCursor` may return `unchanged: true`; callers then keep their existing projection. The queue marker is
bound to the complete response-shaping query, page, projected metadata, activity, and personal read state. The detail
marker covers the complete safe detail projection, including timeline changes that do not increment the inquiry
revision. `knownRevision` remains a compatibility input for detail reads but never determines `unchanged`.

External messages and internal notes are immutable plain text up to 3,000 characters. Message and note inputs carry
actor-bound idempotency keys. State commands carry an expected revision; conflicts return `INQUIRY_CONFLICT` with a
safe current detail projection when available. Read-position responses contain only the updated unread projection.
Contact reveal is read-only and does not change the stored contact state.

Attachment draft upload instructions are short-lived and limited to PNG, JPEG, WebP, or PDF up to 5 MiB. Preview and
download never return a public or signed storage URL. Payload fetches the internally signed object only from the exact
configured storage origin and bucket path, bounds the response to 5 MiB, allowlists the MIME type, and returns the
bytes with safe disposition, `nosniff`, sandbox, and private no-store headers. The Dashboard BFF proxies those bytes
through its same-origin route. Successful authorized attachment activity schedules a bounded best-effort sweep of up
to 50 unbound `draft`, `verified`, or `discarded` records created at least 24 hours earlier. Bound attachments are
always excluded; storage deletion failures remain retryable and never change the endpoint response.

Before creating a storage reservation or issuing a presigned upload, one serializable command transaction enforces at
most 10 active `draft` or `verified` attachments per actor and 100 per clinic. The same transaction limits new
reservations to 20 per actor and 200 per clinic in 15 minutes. Serialization conflicts receive up to three transaction
attempts; an exhausted capacity race returns `INQUIRY_RATE_LIMITED` without issuing an upload URL.

All JSON success and error responses use `Cache-Control: private, no-store`, `Pragma: no-cache`, `Expires: 0`, and
`Vary: Authorization, X-Findmydoc-Clinic-Dashboard-Contract`. The stable inquiry error codes are
`INQUIRY_INVALID_INPUT`, `INQUIRY_UNAUTHORIZED`,
`INQUIRY_ACCESS_DENIED`, `INQUIRY_NOT_FOUND`, `INQUIRY_CONFLICT`, `INQUIRY_INVALID_STATE`,
`INQUIRY_PAYLOAD_TOO_LARGE`, `INQUIRY_UNSUPPORTED_MEDIA_TYPE`, `INQUIRY_RATE_LIMITED`,
`INQUIRY_SERVICE_UNAVAILABLE`, `INQUIRY_SERVICE_TIMEOUT`, and `INQUIRY_REAUTHENTICATION_REQUIRED`. Raw Payload,
Supabase, database, and storage errors never cross this boundary.

The Dashboard BFF remains responsible for its same-origin session-bound CSRF guard on mutations. These server-to-server
Payload endpoints do not add browser CORS access or a second CSRF scheme.

### Current open inquiry inventory

`GET /api/clinic-dashboard/clinics/:clinicId/inquiries/open-inventory` uses the inquiry communication contract and
`clinic-scope-v1`. It requires the current approved clinic principal and revalidates the exact selected clinic. No
query parameters are accepted. The complete closed result is `{ count: number }`, a nonnegative safe integer.

The native inquiry read counts the entire authorized open, non-spam population across submitted, in_review and
contacted handling states. Existing legacy records use the same lifecycle and handling projection as the queue.
Creation dates, pagination, searches, list restrictions, reporting periods and personal unread positions do not limit
the inventory. An inquiry preparation is a separate record and never enters this population. Source deletion and
retention rules continue to own the stored inquiry lifecycle. The read changes neither inquiry status nor read
positions. Authorization is checked again after the source count; revoked access and source failures return no count.

The endpoint remains private/no-store and uses sanitized inquiry errors. This private read has no public-cache impact,
shared cache, persistent aggregate, scheduled write or schema migration.

### Inquiry moderation contract

A clinic or patient participant may report one immutable opposite-party external message, private attachment, or the
whole conversation. The report accepts an actor-bound idempotency key and exactly one category:
`harassment-threats`, `spam-fraud-impersonation`, `suspected-illegal-content`, `privacy-concern`, or `other`.
`other` requires a description. Internal notes cannot be reported. Reporter identity, report text, and moderation
audit data never enter participant projections. Creating a report opens a case but never restricts content or an
identity automatically.

Platform access is additive. Only a platform staff identity with `conversation-moderation` may use the focused
moderation service. The initial read returns the reported object and the minimum necessary metadata and context. A
reasoned, audited expansion is required before reading more external conversation content; a whole-conversation report
starts with that external scope. Generic collection, REST, GraphQL, and admin browsing remains disabled. The platform
routes are `POST /api/platform/inquiry-moderation/cases/read`,
`POST /api/platform/inquiry-moderation/cases/expand-access`,
`POST /api/platform/inquiry-moderation/cases/decision`, and
`POST /api/platform/inquiry-moderation/cases/appeal-decision`.

A decision may record no action, restrict one reported content item, restrict the conversation, or suspend the
affected participant from external inquiry messaging. Sent text and attachment records remain immutable. A content
restriction preserves actor and time but replaces text with an unavailable state; an attachment restriction also
hides file name, MIME type, size, preview, and download. A conversation restriction blocks external messages from both
participants while clinic internal notes remain available. An identity suspension blocks the affected actor from
writing across all conversations but retains login, history reads, and the appeal path. The service enforces every
restriction inside the write transaction and returns `canReply: false` in current projections.

Moderation and inquiry lifecycle are independent. A moderation decision neither closes nor reopens an inquiry.
Restriction and restoration append neutral system events and may change ordering, but never create personal unread
activity. The affected participant receives only the safe category, optional measure end, and one text-only appeal;
the other participant receives only the minimum restriction state needed to explain unavailable content or disabled
messaging. An upheld appeal leaves the measure unchanged. An overturned appeal restores the original unchanged content
and appends a neutral restoration event. A later hard-delete remains terminal and is outside this contract.

Patient reporting and appeal use `POST /api/patient/inquiries/report` and
`POST /api/patient/inquiries/appeal`. Participant routes use the stable moderation errors
`MODERATION_INVALID_INPUT`, `MODERATION_UNAUTHORIZED`, `MODERATION_ACCESS_DENIED`, `MODERATION_NOT_FOUND`,
`MODERATION_CONFLICT`, `MODERATION_INVALID_STATE`, `MODERATION_RATE_LIMITED`, and
`MODERATION_SERVICE_UNAVAILABLE`. Raw case data and internal errors never cross the boundary.

The cache decision is `no-public-impact`. All inquiry communication collections, including the ephemeral transaction
lock collection, are cataloged as `private-live`; there
are no public reads, tags, paths, planner events, or public revalidation owners. This contract does not suppress a
separate public invalidation event if a future inquiry mutation gains an explicitly approved public effect.

### Inquiry retention, holds, and cutover

Inquiry retention is a separate private platform capability. Generic collection, REST, GraphQL, and admin browsing of
retention policies, legal holds, and deletion proofs remains disabled. Only a platform staff principal with the
additive `inquiry-retention` capability may use these focused routes:

| Method and route | Result |
| --- | --- |
| `POST /api/platform/inquiry-retention/review-queue` | Returns a bounded, cursor-paginated page of records whose review deadline has passed, excluding records under an active scoped legal hold. |
| `POST /api/platform/inquiry-retention/cutover` | Migrates a bounded batch of pre-communication inquiries deterministically. |
| `POST /api/platform/inquiry-retention/legal-holds/place` | Places one case-specific hold with a reason category, responsible function, and review date. |
| `POST /api/platform/inquiry-retention/legal-holds/release` | Releases one active hold without changing the record's original review deadline. |
| `POST /api/platform/inquiry-retention/content/hard-delete` | Irreversibly removes one explicitly named message or attachment after hold checks and leaves a content-free tombstone. |
| `POST /api/platform/inquiry-retention/anonymize` | Removes direct patient identifiers and identity bindings from one inquiry package while preserving separately retained communication. |
| `POST /api/platform/inquiry-retention/hard-delete` | Irreversibly removes all communication-package content and direct identity bindings after hold checks. |
| `POST /api/platform/inquiry-retention/pending-deletes/recover` | Continues a bounded, cursor-paginated batch of attachment deletes whose database intent was committed before storage cleanup finished. |

The initial policy is version `2026-08-24`. An inquiry becomes review-due 12 calendar months after its latest external
patient-clinic message, or after inquiry creation when no external message exists. Only a later external message moves
that basis. A moderation case becomes review-due 24 calendar months after its final decision or appeal and after every
effective measure has ended. Policy versions are stamped on records when they enter the domain; later policy versions
apply only to future records selected by their effective date.

A passed deadline marks a record for human review. It never deletes, anonymizes, or hides data automatically. An
active legal hold removes only the matching inquiry or moderation case from the review queue. Releasing the hold
reveals the same stored deadline again. Hold placement and release are audited, actor-derived operations; clients
cannot supply an authoritative actor or capability.

Cutover does not infer a patient from email, create a conversation, or copy the original inquiry into a second message.
Legacy `closed` maps to handling `submitted` plus lifecycle `closed` and receives exactly one clinic-only
`legacy-closed-migrated` system event. That event uses the system actor, does not affect activity ordering, and does not
change unread state. Repeating cutover is idempotent.

Clinic offboarding does not rewrite or remove patient history. Messaging requires an approved, synchronized, activated
staff principal with current local or group access to the clinic. Group assignment alone does not grant availability.
Without such a principal, the patient projection remains readable but reports `messagingAvailable: false` and disables replies.
The record's timestamps, retention basis, restrictions, and policy version remain unchanged.

The focused content hard-delete route accepts only an inquiry, a message or attachment target, and an authorized reason
category. It rejects active legal holds, removes attachment objects through the private storage gateway, replaces
visible content at its original timeline position, and writes a minimal content-free proof. The proof's deterministic
opaque tombstone keeps the item deleted in projections even if a stale database restore reintroduces earlier fields.
A hard-deleted content state takes precedence over any later moderation appeal. Attachment deletion first persists a
terminal pending tombstone, then removes private storage objects, and only then finalizes the proof. An authorized
operator can resume abandoned or failed storage work through the recovery route. Its opaque cursor advances past a
fully failing batch, so later pending deletes remain reachable; a later pass from the beginning retries failures.

Patient identity anonymization nulls the patient relation, contact fields, creation actor binding, patient-authored
actor bindings, patient read position, and patient relations in moderation evidence. The clinic projection becomes
`Deleted patient`, exposes no contact action, and retains only the allowed conversation and internal-note history.
Patient account deletion is rejected until every linked inquiry has reached that terminal identity state.

Whole-package hard delete additionally removes the original request, external messages, internal notes, attachment
metadata, and private attachment objects. It retains only content-free placeholders at their original timestamps plus
the minimal technical deletion proof. Package proofs take precedence over restored application rows, and an explicit
replay re-applies the scrub. Active inquiry or moderation-case holds block both first-time operations.

All retention collections and routes are `private-live`. Responses use private no-store headers, and the cache decision
is `no-public-impact`: there are no public reads, tags, paths, planner events, revalidation owners, or public cache
flushes for review, hold, cutover, or offboarding operations.

The public `POST /api/clinic-contact-requests` route stores a private, unsent preparation after the visitor authorizes
account creation and later submission. The clinic cannot see it, and preparation creates no inquiry or notification.
After identity verification and the required password evidence, the My inquiries handoff rechecks verified patient
access and calls the inquiry creation command. The command validates the clinic and optional doctor or treatment,
deduplicates the submission, initializes the inquiry, and appends a content-free `inquiry-created` audit event in the
same transaction. [Prepared inquiry handoff](../security/auth-actions.md#prepared-inquiry-handoff)

## Dashboard-facing Route Semantics

The Dashboard owns its same-origin routes. The paired Dashboard architecture defines their local boundaries; this
repository owns only the upstream Payload behavior they require.

| Dashboard operation | Upstream behavior |
| --- | --- |
| Initial server render | Server-only client requests the Payload bootstrap directly with the current access token. |
| Client bootstrap refresh | Same-origin Dashboard Route Handler returns the same projected bootstrap DTO. |
| Capability read | Route-specific Payload REST or custom endpoint returns a purpose-limited DTO. |
| Capability mutation | Payload validates the principal and derives clinic and actor before applying the mutation. |
| Login, refresh and logout | Supabase manages the session. Bootstrap checks Website authorization. |
| Invitation and recovery | The BFF signs `requestRecovery`, `validateAction`, `confirmAction` and `completeAction` requests under the [auth-action protocol](auth-action-protocol.md). |

There is no catch-all route that accepts a Payload path, collection slug, query, or arbitrary request body from the
browser.

### Review publication, response, and appeal upstream contract

The Website provides the Payload persistence and authorization contract; the Dashboard follow-up provides
purpose-limited same-origin BFF routes and UI DTOs. The Dashboard browser never calls these collections or endpoints
directly. The read-only integration for `clinic-dashboard#106` uses private, uncached BFF reads and performs no review
moderation or withdrawal mutation.

#### Current review workload

`GET /api/clinic-dashboard/clinics/:clinicId/reviews/workload` negotiates `clinic-scope-v1`, reauthorizes the current clinic principal and exact selected clinic, and returns a closed object containing only nonnegative integer `reviewsToAnswerCount` and `pendingModerationCount`. It accepts no query parameters. Responses are private and `no-store`; failures contain only the existing sanitized error code.

Workload and open-inventory reads use the current authorized source on each request. A newly stored inquiry, closure or reopening, response submission, moderation decision or pending response revision changes the next eligible summary read. Reads do not change inquiry handling, lifecycle or personal read positions, and do not submit or revise review responses. No persistent aggregate or shared summary cache is involved.

The producer traverses every authorized approved, non-deleted review and current response workflow through Payload Local API access checks. The main count reuses the public projection, including context, redaction and placeholder presentations and excluding withdrawn and removed reviews. Any pending, approved, rejected or blocked response excludes the review from that count. The second count counts pending current workflows once, including a pending revision alongside a published answer. Response history and edits add no items. Deleted or unapproved review parents do not contribute either figure. Missing pages, changed pagination totals, invalid ownership, source failures or lost access fail the complete result.

These current inventories do not extend the four-count reporting schema and do not accept reporting periods or review-list filters. The read changes no review, response, moderation workflow or receipt.

#### Review states and current reads

Appeal decisions and public review measures are independent. An `upheld` appeal changes neither the review status nor
its public output. Review publication is controlled by `publicMeasure`, while author withdrawal is controlled by
`withdrawalState`:

| State | Public text | Stars, count, date, and public author | Public clinic response |
| --- | --- | --- | --- |
| `publicMeasure=none`, `withdrawalState=active` | Original `comment` | Included | Included when independently approved and non-blocked |
| `publicMeasure=context`, `withdrawalState=active` | Original `comment` plus factual `publicNotice` | Included | Included when independently approved and non-blocked |
| `publicMeasure=redaction`, `withdrawalState=active` | Separate readable `publicComment` plus the fixed factual removal notice | Included | Included when independently approved and non-blocked |
| `publicMeasure=placeholder`, `withdrawalState=active` | Fixed neutral `publicNotice`; no review text | Included | Hidden |
| `publicMeasure=removed` | Omitted without a placeholder | Excluded | Hidden |
| `withdrawalState=withdrawn` | Omitted without a placeholder, regardless of measure | Excluded | Hidden |

There is no public `under_review` display and no black-bar rendering. `status` remains the existing
`pending | approved | rejected` approval state. Moderation and withdrawal commands never set it automatically.

The standard Payload REST collection routes remain the current-read contract:

- `GET /api/reviews` and `GET /api/reviews/:id` return platform staff all review states and fields.
- `GET /api/clinic-dashboard/clinics/:clinicId/reviews/:id` returns an ordinary exact clinic review in a closed `{ data }` envelope. It revalidates the current clinic principal and source scope, takes no query and intersects the explicit clinic path with current source authorization, and returns `404 TARGET_UNAVAILABLE` for a missing, foreign, rejected or trashed record. Its independently executable examples live in `tests/fixtures/clinic-review-detail-v1.json`. The response exposes the current permitted text projection, treatment, rating and publication/withdrawal state. Removed or withdrawn rows remain available to their clinic but omit author name and written content. The route is private and uncached; it does not read versions or create notification receipts.
- The same routes return clinic staff approved reviews only for currently eligible local or group clinics, including logically removed and
  withdrawn rows. Clinic fields are limited to the public measure/text/notice, moderation time, withdrawal
  state/source/time, rating/date/public author, and ordinary review relationships. Raw `comment` is returned only for
  active `none` or `context` rows. Internal reasons, patient relation, named audit actors, and raw redacted, placeholder,
  removed, or withdrawn text are omitted.
- Patients and anonymous callers receive only approved, active `none | context | redaction | placeholder` rows.
  Among moderation fields they receive only `publicMeasure`, `publicComment`, and `publicNotice`; field access removes
  raw text whenever the selected measure does not permit it. Removed and withdrawn reviews are absent.

`publicComment` is meaningful only for `redaction`. `publicNotice` is caller-authored only for `context`; redaction and
placeholder use Website-owned fixed notices. Empty fields may be absent or `null` according to standard Payload REST
serialization, so consumers must discriminate on `publicMeasure` rather than field presence.

#### Private clinic-target review operations

The Dashboard uses only the dedicated `/api/clinic-dashboard/clinics/:clinicId` review family. Every operation requires `X-Findmydoc-Clinic-Scope-Contract: clinic-scope-v1` and fresh current target access. Responses vary by authorization and scope contract and remain `private, no-store`.

| Operation | Contract |
| --- | --- |
| `GET /reviews` | Approved target reviews, bounded page/limit and the existing period/rating/treatment/visibility filters; unknown or duplicate query keys fail closed. Returns minimized public review projections and pagination metadata. |
| `GET /reviews/:id` | Closed exact `{ data }` detail, independent of loaded list filters and pages. |
| `GET /reviews/:id/record?depth=1` | The same permitted current review projection as a direct record for existing workflow preflight. |
| `GET /reviews/:id/publication-history` | Existing sanitized publication-history projection and revision-bound cursor. |
| `GET /review-responses` and `/review-appeals` | Only workflows for a bounded fixed set of approved reviews in the explicit target clinic. |
| `GET /review-responses/versions` and `/review-appeals/versions` | Existing permitted workflow history after current exact source authorization. |
| `POST /review-responses` and `/review-appeals` | Existing response or appeal submission; clinic and actor are source-derived. |
| `PATCH /review-responses/:workflowId` | Existing pending-response revision after exact review and workflow ownership checks. |

Commands require the configured Dashboard origin, JSON content type and a strict body bounded to 16 KiB. Native Payload access, operation permissions, computed fields, moderation transitions and versions remain authoritative. Response and appeal writes hold the actual clinic, current staff and group barriers, recheck source eligibility and ownership before commit, and serialize with assignment or group membership changes. No public projection, capture activation, retention or moderation policy changes are implied.

#### Version and publication-history reads

Reviews use unlimited, immutable Payload native versions. Raw native history remains platform-only through standard
Payload REST:

- `GET /api/reviews/versions?where[parent][equals]=<reviewId>`
- `GET /api/reviews/versions/<versionId>`

Clinic staff must not use the raw version routes because an older version can contain text that a later redaction,
removal, or withdrawal makes unsafe. The clinic-safe fallback is
`GET /api/reviews/<reviewId>/publication-history?limit=25&cursor=<opaque>`. It returns platform staff any available
review, or a currently eligible source clinic only when the current review remains approved and not physically deleted:

```ts
type ReviewPublicationHistoryResponseDTO = {
  data: {
    reviewId: number | string
    versions: Array<{
      id: number | string | null
      recordedAt: string | null
      status: "pending" | "approved" | "rejected"
      starRating: number
      reviewDate: string
      publicAuthorName: string | null
      publicMeasure: "none" | "context" | "redaction" | "placeholder" | "removed"
      withdrawalState: "active" | "withdrawn"
      withdrawalSource: "patient" | "platform" | null
      withdrawnAt: string | null
      publicText: string | null
      publicNotice: string | null
      actorType: "patient" | "platform_staff" | "system"
    }>
    pagination: {
      limit: number
      hasNextPage: boolean
      nextCursor: string | null
    }
  }
}
```

The route uses keyset pagination ordered by native version `createdAt DESC, id DESC`. `limit` defaults to `25` and
accepts only integers from `1` through `100`. There are no page numbers, offsets, or total counts. When
`hasNextPage=true`, the caller sends the returned opaque `nextCursor` unchanged with the same review ID; the final page
returns `nextCursor=null`. The cursor is versioned and bound to both the route review and the current review revision.
It never supplies or overrides authorization scope.

Authorization and clinic-tenant hiding run before query validation. Missing authentication returns
`401 UNAUTHORIZED`; authenticated principals other than platform or clinic staff receive `403 FORBIDDEN`; a missing,
physically deleted, non-approved clinic review, or review from another clinic returns `404 NOT_FOUND`. Unknown query
parameters, repeated parameters, an invalid `limit`, a malformed cursor, or a cursor from another review return
`400 INVALID_INPUT`. A review update after a cursor was issued returns `409 HISTORY_CHANGED`; the
`clinic-dashboard#106` reader must discard that cursor and its accumulated pages, then restart from the first page.
Infrastructure failures return `503 UNAVAILABLE`.

`publicText`, `publicNotice`, and `publicAuthorName` are gated by the current review state across the entire history. A
historical value is returned only when it exactly matches the currently safe public projection; superseded text,
notices, and author names stay hidden. A current removal or withdrawal exposes no historical text or notice, and a
current anonymous author preference exposes no historical author name. The DTO never contains the patient relation,
original unsafe text, internal reasons, staff identity, or actor relations. A clinic request for another tenant returns
`404`; public and patient principals receive no history access. Every response is `private, no-store`.

#### Website-owned mutations

The following Website operator/author commands are not part of the read-only Dashboard integration:

| Method and route | Authorization and effect |
| --- | --- |
| `POST /api/reviews/<id>/moderation` | Platform only. Accepts a validated `measure` and internal `reason`; context also requires `publicNotice`, redaction also requires `publicComment`. Server records actor/time and fixed notices. A withdrawn review returns `409 REVIEW_WITHDRAWN`. |
| `POST /api/reviews/<id>/withdraw` | Owning patient, or platform staff documenting a verified author request. Platform requests require `reason`; actor/time/source are server-derived. Repeated withdrawal is idempotent and creates no version. |
| `POST /api/reviews/<id>/withdrawal-correction` | Platform only with required `reason`. Reactivates an erroneously withdrawn review and records a native version; it does not change the existing public measure. |

Withdrawal is terminal until the audited platform correction. It logically removes the review, star contribution,
published response, and any future published patient addition without deleting records or versions. No patient-addition
model exists today; that final clause is a future invariant, not a field or endpoint in this contract.

#### Response and appeal reads

- `reviewResponses` contains exactly one workflow per review. Clinic staff create or edit only the pending response for
  their assigned clinic. Platform approval copies it to the public projection; rejection leaves an existing public
  response unchanged; blocking removes the public projection from public reads. Public response access additionally
  requires the parent review to be active with measure `none`, `context`, or `redaction`.
- `reviewAppeals` contains at most one appeal per review. A clinic submission is immutable. Platform staff alone move
  `submitted -> under_review -> upheld | dismissed`. The terminal state records only the appeal decision: `upheld`
  neither changes the review nor blocks or edits its clinic response. Any public review measure is a separate review
  moderation operation. Before an appeal can enter `upheld`, that operation must record an explicit measure and reason
  after the appeal was submitted; `none` is the explicit no-change decision.
- Both response and appeal collections use unlimited Payload native versions. Platform staff can read all versions,
  clinic staff can read their clinic's versions, and public or patient principals cannot read versions. Restore and
  normal physical deletion are disabled.
- Clinic and actor values are derived from the authenticated principal and related review. DTOs must not accept them as
  authoritative browser input.
- Actor audit relations are internal and nullable. Account erasure removes the relation from current and version rows;
  action type, time, workflow state, and moderation reason remain.

Public clinic-detail reads include only the approved, non-blocked response body, current clinic name, and approval
date. They never include staff identity, pending text, moderation reasons, appeal data, or version history.

All state-changing Dashboard routes use one shared mutation guard rather than route-local CSRF implementations. The
guard validates the session and exact origin, then verifies a stateless HMAC-signed CSRF token bound to the current
Supabase session. Public forms use a pre-session token; deployed cookies are host-only and secure. This protection
belongs entirely to the Dashboard BFF and requires no Payload change.

## Error Mapping

Bootstrap errors have stable status and code pairs.

| Payload or upstream condition | Payload result | Session effect |
| --- | --- | --- |
| Missing or unsupported scope contract or unsupported Dashboard contract | `400` with `CLINIC_DASHBOARD_INVALID_CONTRACT` | Withhold clinic data. Check provider and consumer versions. |
| Missing or invalid explicit Bearer token, non-clinic principal, conflicting identity mapping, or valid identity without matching clinic staff | `401` with `CLINIC_DASHBOARD_UNAUTHORIZED` | Dashboard may refresh once. A second `401` clears invalid cookies. Staff is never created during authentication. |
| Principal not eligible for personal Dashboard access | `403` with `CLINIC_DASHBOARD_ACCESS_DENIED` | Preserve the session so the Dashboard can render an access-state explanation. |
| Confirmed database outage during initialization, identity lookup or clinic access | `503` with `DATABASE_TEMPORARILY_UNAVAILABLE` per [ADR 027](../adrs/027-adr-database-runtime-connection-modes.md) | Preserve the session and offer a retry. |
| Other upstream outage or uncertain cause | `503` with `CLINIC_DASHBOARD_TEMPORARILY_UNAVAILABLE` | Preserve the session and offer a retry. |

Capability routes additionally use these general semantics:

The Dashboard applies its one-refresh policy to the initial page read through a protected same-origin recovery form.
Its React Server Component reads Payload directly and does not mutate cookies. After a bootstrap `401`, the browser
posts to the Dashboard recovery handler, which refreshes once, retries with the new token, and propagates cookies before
returning to the page. A bounded return marker prevents another automatic refresh; persistent rejection clears local
Dashboard auth cookies before login. Writable Dashboard Route Handlers keep their existing refresh-and-retry path.
The [Dashboard initial page recovery contract](https://github.com/findmydoc-platform/clinic-dashboard/blob/main/docs/authentication-and-bff.md#initial-page-recovery-and-writable-requests)
owns these routes and guards. The recovery policy applies to the person-scoped bootstrap documented above; an empty authorized clinic set preserves the valid personal session.

| Payload or upstream condition | Dashboard BFF result | Session effect |
| --- | --- | --- |
| Invalid request input | `400 Bad Request` with a stable error code | Preserve the session. |
| Business-incomplete publish input | `422 Unprocessable Entity` with `CLINIC_PROFILE_INVALID_INPUT` | Preserve the session and keep the draft. |
| Missing active draft | `404 Not Found` with `CLINIC_PROFILE_DRAFT_NOT_FOUND` | Preserve the session and refresh the profile snapshot. |
| Conflict with current business state | `409 Conflict` with a stable error code | Preserve the session and allow a controlled refresh. |
| Payload unavailable or timed out | `502 Bad Gateway` or `504 Gateway Timeout` | Preserve the session; do not present an upstream outage as logout. |

Clinic profile address capabilities use the Payload relationship contract directly: the clinic country references the
`countries` record with ISO code `TR`, and the city references a `cities` record owned by that country. Relationship
options for clinic profile editing expose only this country and its cities. Payload rejects a different country or a
city-country mismatch even when a client submits manipulated identifiers.

Error bodies expose stable machine-readable codes and safe user-facing categories. They do not expose tokens, raw
Payload errors, SQL details, stack traces, clinic data from a denied request, or Supabase response bodies.

Every bootstrap and clinic-profile response, including errors, carries these cache headers:

```text
Cache-Control: private, no-store
Pragma: no-cache
Expires: 0
```

Bootstrap varies by Authorization, the inquiry-domain contract and the clinic-scope contract headers.
The profile endpoints also vary by the clinic-profile contract header.

## Environment Matrix

| Environment | Dashboard origin | Supabase | Payload API | Callback allowlist |
| --- | --- | --- | --- | --- |
| Local | `http://localhost:3000` | Staging | Exact `https://preview.findmydoc.eu` | Exact `http://localhost:3000/auth/callback` |
| Main Preview | `https://clinics.preview.findmydoc.eu` and the validated current deployment host | Staging | Exact `https://preview.findmydoc.eu` | Stable and validated deployment `/auth/callback` URLs |
| Pull-request preview | Validated current Vercel deployment and stable Preview origin | Staging | Exact `https://preview.findmydoc.eu` | `https://clinic-dashboard-*-findmydoc.vercel.app/auth/callback` |
| Production | `https://clinics.findmydoc.eu` | Production | Exact `https://findmydoc.eu` | Exact `https://clinics.findmydoc.eu/auth/callback` |

The Dashboard validates `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `PAYLOAD_API_URL`, and its expected origin as one
environment bundle. No service-role key is permitted. Preview origin derivation may use trusted Vercel metadata after
validating the expected project suffix and HTTPS scheme; it must not trust an arbitrary request `Host` header.

Ordinary local use requires the same exact Preview API origin. Only the isolated, non-deployed acceptance test can
use a loopback HTTP provider with controlled authentication. The client rejects redirects and never forwards tokens
across origins. Vercel Preview protection controls deployment access separately from application authentication.

Payload does not add Dashboard origins to CORS. Business requests carry the current user's Bearer token. The
[account protocol](auth-action-protocol.md) authenticates service requests with an environment-specific HMAC.

## Cache and Data Handling

All Dashboard authentication, principal, clinic, capability, and authenticated business responses remain
`private-live` and use private, no-store semantics. The BFF does not add those reads or responses to the website's
public cache policy, tags, revalidation planner, or public discovery routes.

Request-local deduplication in one Dashboard render is allowed. Persistent Dashboard copies, ISR, shared Vercel Data
Cache entries, or stale-while-revalidate behavior for authenticated data are not allowed by this architecture.

Payload mutations that affect existing public website surfaces still execute their established ADR 023 revalidation
events, tags, and bounded paths. A private BFF response never suppresses public invalidation. This architecture adds no
new cache class, tag family, invalidation owner, or event.

An approved or blocked clinic-response change revalidates the existing clinic-detail collection, entity, surface,
surface-instance, clinic slug, and bounded clinic path. Pending edits and rejected replacements that preserve the
current public response remain private-live. Every appeal transition, including `upheld`, is private-live because it
changes neither the public review nor its response. Appeal-only seed jobs therefore have no public-cache flush scope.

## Verification Contract

The architecture remains valid only while the following properties hold:

- Browser network evidence contains Dashboard-origin application requests and authentication navigation only; it
  contains no browser request to Payload.
- Browser JavaScript cannot read access or refresh tokens.
- Payload derives current authorized clinics and capabilities from the personal principal for every request, and authorizes each explicit business target at the source.
- Bootstrap and capability DTOs contain no unapproved internal fields.
- Every state-changing Dashboard route uses the central session-bound HMAC-CSRF guard; Payload remains unchanged.
- The Payload client accepts only the exact environment origin and does not follow authenticated redirects.
- Invalid, missing, conflicting, and ineligible principals fail closed with the documented status mapping.
- Temporary or uncertain Supabase refresh and verification failures block access and preserve session cookies for retry. A confirmed invalid session ends access.
- Local, preview, and production configurations reject cross-environment combinations.
- Authenticated responses bypass shared and durable caches.
- Public-impacting Payload mutations retain their established ADR 023 revalidation behavior.

## Selected-clinic doctor operations

Doctor directory and update-detail reads use `GET /api/clinic-dashboard/clinics/:clinicId/doctors` with the existing bounded Payload query shape. Doctor creation and conditional image assignment use POST and PATCH on that path; exact updates use PATCH `/:id`. Specialty reads and creation use `/doctor-specialties`; exact updates use `/doctor-specialties/:id`. Doctor image upload and cleanup use POST `/doctor-media` and DELETE `/doctor-media/:id`. These requests retain ordinary collection access and return private, uncached responses, including errors. A caller-supplied query is combined with the source clinic constraint and cannot broaden it.

`GET /api/clinic-dashboard/clinics/:clinicId/doctors/:id/image` resolves the current doctor profile image, actual media doctor and clinic before reading its same-origin Payload file. It forwards the verified server-side bearer only to that configured origin, rejects redirects and unsupported formats, and bounds image reads to 5 MiB. Existing upload validation remains 4 MiB with its existing accepted formats. Public media file access remains governed by the existing publication policy.

The source derives current local/group eligibility through `readClinicPrincipalAccess` and `readClinicTargetAccess`; path and body identifiers only select records. Direct `doctors`, `doctorspecialties`, `doctortreatments` and `doctorMedia` collection operations use the same source policy. Doctor clinic ownership cannot be reassigned by clinic staff. Specialty/treatment joins retain their real doctor parent, controlled reference validation and existing platform-only delete policy. Doctor images retain immutable doctor ownership and must belong to both the selected doctor and clinic. Staff reads require the stored media clinic and current doctor clinic to match one eligible clinic, including targetless native reads. Native foreign keys preserve required media ownership; media must be removed before its doctor is hard-deleted. Defensive cleanup of historical orphan rows, if present, permits only platform/internal deletion with an active native transaction. Target-bound requests and clinic/patient actors cannot use that cleanup path; create, update and orphan reassignment remain denied. Any remaining clinic source retains its barrier. A group principal must explicitly select a creation clinic, even when its eligible set has one member.

Platform staff can permanently delete an already-trashed doctor whose clinic no longer exists through a targetless native operation. This cleanup requires its original active native transaction and preserves native relationship dependency constraints. Clinic-target-bound requests, other principals, live clinicless doctors, edits and reassignment cannot use this exception.

`src/features/doctorProfiles/authorization.ts` supplies the native `guardDoctorOperation`, `guardDoctorChange` and `verifyDoctorOperation` hooks. Payload starts the outer transaction before `beforeOperation`; nested ownership lookups carry the same request. Original and proposed clinic sources acquire the shared clinic/group/person barriers, and final current authorization runs before native commit. Missing native ownership fails closed. No runtime SQL, isolation override or new retry loop is introduced. These are doctor-child hooks; they do not convert clinic treatments or master specialty/treatment management.

Cache impact is `public-cached`: the existing Doctor and DoctorSpecialty change/delete hooks retain old/new source identities and dispatch the existing clinic-surface planner events. Existing Clinic Detail/Listing tags and bounded paths remain Website-owned. Private directory, editor, image and authorization state stays live and is never placed in a public cache.
