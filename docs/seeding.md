# Seeding System

This document describes how baseline and demo seeding works.

## Overview
We separate **baseline** reference data (idempotent, required) from **demo** sample content (optional, resettable).

| Type | Purpose | Idempotent | Destructive | Prod Allowed | Error Policy |
|------|---------|-----------|-------------|--------------|--------------|
| Baseline | Core reference taxonomy + globals | Yes | Only with explicit non-production reset | Yes | Fail-fast |
| Demo | Sample marketing / clinical data for local dev & demos | Best-effort | Yes with `reset=1` | No (blocked) | Aggregate (tiered) |

Production invariant:
- Production may create or update baseline reference data only.
- Demo, preview, or sample records must not be created in production through the dashboard, retry flow, queued task execution, CLI, or direct seed helpers.
- Preview and development may use demo data because those environments are already visibly separated from production.

## Collections Classification
Baseline units (ordered):
1. Globals (navigation/footer)
2. Medical Specialties
3. Accreditations
4. Countries & Cities
5. Treatments
6. Tags
7. Categories

Demo units (current):
- Posts
- Clinics
- Doctors
- Patients
- Treatments (+ relations)
- Reviews
- Review responses and appeals, including native-version history fixtures

The demo plan creates clinics with pending publication and approved Dashboard participation. It uploads
clinic images, attaches the profile galleries, creates inactive doctors and sets their portraits. It then
creates inactive clinic offers and links doctors to catalogue treatments offered by their own clinic.
The platform seed operator activates doctors first and offers second. The last clinic step applies the
publication status from the fixture before reviews are imported. Nine clinics have weekly hours, a
published gallery image and at least one active pair. Bosphorus remains pending.

The initial writes leave existing publication and activation states alone. Each follow-up looks up the
live record by stable ID and updates only its gallery, portrait, activation or publication field. Missing
records fail the follow-up. A repeated import skips matching follow-up values. A queued import includes
both clinic details and the listing comparison in its final cache flush after doctor or assignment writes.

Review workflow fixtures run in dependency order: reviews, safe interim review moderations, response end states,
initial appeals, final review moderations, and final appeals. This keeps private source text non-public before related
workflow records are created, preserves the required Review versions, and records an audited moderation after
submission before an upheld appeal is written.

Review workflow writes are version-idempotent: a rerun skips a snapshot already present in Payload's native version
history, including a completed withdrawal. The staged appeal and moderation jobs share one atomic public history;
an incomplete chain withholds its review-dependent cache scope while independent public seed work still flushes.
Retrying any failed job in that chain replays the complete idempotent group in dependency order, including queued
follow-up steps, before the existing `disableRevalidate` writes receive one `seed-final-flush`.

Demo reset deletes collections in this order. Every phase runs sequentially and stops on failure.

| Phase | Collection order |
| --- | --- |
| Reviews | `reviewAppeals` → `reviewResponses` → `reviews` |
| Inquiry administration | `inquiryLegalHolds` → `inquiryDeletionProofs` → `inquiryModerationEvents` → `inquiryModerationCases` |
| Inquiry communication | `inquiryAuditEvents` → `inquiryReadPositions` → `inquiryInternalNotes` → `inquiryMessages` → `inquiryAttachments` → `inquiryConversations` → `patientClinicInquiries` |
| Clinic dependencies | `favoriteclinics` → `doctortreatments` → `doctorspecialties` → `clinictreatments` → `clinicProfileDrafts` → `clinicApplications` |
| Galleries | `clinicGalleryEntries` → `clinicGalleryMedia` |
| Doctors and clinics | `doctorMedia` → `doctors` → `clinics` → `clinicMedia` |
| Other demo content | `posts` → `userProfileMedia` |
| Baseline reset only | `treatments` → `categories` → `tags` → `accreditation` → `medical-specialties` → `cities` → `countries` |
| Shared media, last | Demo-only `platformContentMedia`; baseline seed IDs are excluded |

Before deleting doctor assignments, the reset moves approved clinics to pending. For each active doctor,
the platform operation previews and confirms which offers must also be deactivated. The reset then
deactivates any remaining active offers. A baseline reset deletes each catalog treatment in its own
transaction after removing the offers and assignments.

A queued reset uses the requesting platform operator. A direct reset with public clinics or active entries
requires the baseline platform seed operator. The reset checks for an operator and a clinic for every
active doctor before deleting files.

Clinic media follows clinics because the media deletion guard rejects images still used by a clinic thumbnail or profile
gallery. Doctor media precedes doctors because its owner relationship is required. Gallery entries precede gallery media.
Inquiry command locks, retention policies, pages, and other system collections remain outside the reset scope.

The direct authentication principals in `platformStaff`, `clinicStaff`, and `patients` are protected from every reset
entrypoint. Before deletion starts, the reset validates that their resettable relations are optional, then clears profile
image relations and clinic assignments that point into the reset scope. Baseline reset also clears patient country
relations before replacing the country reference data. These technical Payload updates suppress clinic staff
authentication synchronization and never create, update, or delete Supabase identities. The relations remain empty after
reset unless a later explicit seed step owns that fixture relationship. Preserved clinic staff therefore have no clinic
tenant access until an operator assigns a new clinic explicitly.

Demo user fixtures remain regular Payload seed units. They may be created or updated by their explicit seed `stableId`,
but their seed context suppresses Supabase user creation. Non-seed principals are not matched or changed by those seed
units.

## Execution Path
The Developer Dashboard is the primary operator entrypoint.

Endpoints used by the widget:
- `POST /api/seed?type=baseline`
- `POST /api/seed?type=demo&reset=1` (optional `reset=1` to clear demo collections first)
- `GET /api/seed?runId=<runId>` – reload the current run snapshot
- `GET /api/seed/advance?runId=<runId>` – advance the next queued job for a run while the dashboard is open

Behavior:
- The widget stores only the active `runId` locally.
- The server stores the run record, per-job state, and append-only logs in Payload KV.
- Reloads use `runId` to restore the exact active run instead of reconstructing it from local browser state.
- Terminal runs are cleared from browser storage and are not restored after reload.
- Media-heavy steps are chunked before queueing so each job stays small enough for the hosted runtime.
- No external cron worker is required; the dashboard advances the run while it is open and resumes from `runId` after reload.

Access control: platform staff only.

Collection imports use Payload's native per-item create/update/delete boundaries. Each operation gets its own
request-bound population loader, including localized follow-up writes and existing media-recovery operations.
The caller's user, context, and any caller-owned transaction remain intact; the importer does not open a second
transaction or discard an unknown transaction. This prevents relationship population from writing a completed
item transaction back into a reused seed caller. Post relations and global imports already start without a reused
request. Domain authorization hooks still enforce their current native transaction and membership requirements.

POST policy:
- POST is enabled in `preview`, `development`, `test`, and `production`.
- Production still rejects demo and reset operations.
- Runtime policy stays strict: demo and reset are blocked in production.
- Retry, advance, queued task execution, CLI, and direct demo helper execution repeat the same runtime policy so stale or manually queued demo jobs fail closed in production.

### Why the job queue exists
Media-heavy seed runs can exceed a single request timeout in hosted environments. The job queue moves uploads and collection writes into smaller background chunks while keeping the operator flow in the dashboard.

This keeps the dashboard responsive, makes retries easier, and avoids the 60-second request ceiling for large media batches.

## Upload Recovery

Seed upload recovery uses Payload's Local API and the configured S3 adapter only. It does not patch upload metadata through direct database or adapter access.

- If a previously seeded S3 object is missing, a normal Payload upload update restores it. If the adapter reports a missing key, the seed flow removes the stale upload through Payload and creates the replacement through the normal upload lifecycle.
- If a trashed upload still blocks a filename, the seed flow clears that filename through a scoped Payload update before retrying the create.
- If an immutable upload owner relation changes, the obsolete upload is deleted through Payload before a replacement is created.

The recovery calls keep the existing seed and cache contexts. They therefore preserve collection hooks, validation, file proxy behavior, and S3 object cleanup.


## Tiered Error Handling Policy
Baseline (critical): first failure aborts and returns HTTP 500 (`status: failed`).

Demo (best‑effort): run every unit, collect errors.
* HTTP 200 + `status: ok` when all succeed
* HTTP 200 + `status: partial` when mix of success + failure
* HTTP 500 + `status: failed` when all fail (signals unusable demo state)

No automatic retry: failures should be visible and fixed at source.

Summary JSON shape (demo example):
```json
{
  "type": "demo",
  "reset": true,
  "status": "partial",
  "baselineFailed": false,
  "startedAt": "2025-08-11T10:00:00.000Z",
  "finishedAt": "2025-08-11T10:00:01.200Z",
  "durationMs": 1200,
  "totals": { "created": 10, "updated": 2 },
  "units": [ { "name": "posts", "created": 5, "updated": 0 } ],
  "partialFailures": [ { "name": "clinics", "error": "Validation error" } ]
}
```

## Reset Semantics & Counts
`reset=1` runs a preflight before the first mutation. The preflight validates seed files and upload assets, confirms that
protected principal relations remain safely nullable, and plans every principal relation cleanup before any collection
is deleted. Both reset types validate the baseline and demo platform media lists before deleting files or changing
relations. Missing or invalid lists fail preflight; a valid empty deletion set does not. A failed preflight leaves the
stored data unchanged.

Both reset types stop during preflight if an unexpired, unsubmitted inquiry preparation references a doctor.
A baseline reset also checks for selected treatments because it removes the treatment catalogue.
Retry after the pending inquiries have been submitted or expired.

After preflight and the queued job's preparation callback, the reset reads inquiry attachments in pages and deletes
both stored draft and ready objects before changing principal relations or deleting any collection. It skips empty keys
and `deleted/` placeholders. This cleanup uses the existing attachment storage gateway, without scanning or clearing the
bucket. Already missing objects allow retries. If storage fails, the reset stops and keeps attachment metadata for a
retry, including keys whose objects were already removed. Error messages identify the phase and document ID without
including object keys or storage URLs. Payload upload collections, including clinic gallery media, retain their native
file deletion lifecycle.

Legal holds and deletion proofs are removed as non-production data. Application deletion does not delete the linked
clinic staff account. Run the reset without concurrent application writes; the reset does not introduce a global write lock.

The reset uses Payload's Local API with permanent-delete semantics. This removes Payload versions and lets upload
hooks clean up stored files. Per-record public cache revalidation stays disabled; the terminal
seed run performs one planner-owned `seed-final-flush` for the affected public surfaces.

Once the destructive phase starts, the reset is intentionally not atomic across collections. A lifecycle or storage
failure may leave a partial reset; the operator must fix the reported cause and rerun the same idempotent reset. The
terminal cache flush also runs after partial public changes; its success does not change a failed reset into a successful one.

Demo reset keeps baseline collections and globals. Both reset types delete only `platformContentMedia` records listed
in the demo seed whose stable IDs are absent from the baseline media seed. An empty difference skips media deletion.
Baseline media and editor-uploaded records outside that scope remain untouched during deletion.

Baseline reset clears the demo scope and baseline reference collections while preserving authentication principals.
The following baseline seed replaces baseline media files and metadata through Payload's upload lifecycle, retaining
existing document IDs. It then updates the configured globals, including home, about, and clinic partner content and
image references. Global documents are not deleted. Keeping baseline media IDs prevents required global image
references from becoming invalid between reset and seeding.

## Idempotency

The initial collection steps import both languages for category titles, tag display names, clinic introductions,
descriptive doctor qualifications, image alternatives and the descriptions of specialties, treatments and
accreditations. The medical catalogs keep their shared source descriptions. Later gallery, portrait and activation steps reuse the same
records. The shared source values identify the original qualifications and remain available for untranslated fields.
These fixtures describe the seed data. Applying the schema migration does not translate existing editorial records.

For records matched by stable ID, the collection importer reads both locales without fallback and fills only
missing translations. It keeps existing text, nonempty qualification lists and explicitly empty image alternatives.
If a missing storage object forces the importer to recreate an upload, it restores the saved translations in
the same database transaction. The demo importer preserves existing localized post URLs. It skips deleted posts
and posts with a draft in either locale, including the step that assigns related posts.
When updating a medical catalog, the importer preserves existing source descriptions, names, treatment tags
and specialties, including specialties that an editor moved to the root. It only uses a fixture translation if
the source description is unchanged or missing.
The importer writes English explicitly before applying German values, independent of the requesting user's
locale. For the two-level specialty tree, children of active parents receive their translations first.
The importer restores deleted parents before adding their children.
This keeps a parent update from copying German breadcrumb IDs into an empty English translation when Payload
resaves its children. For new trees, the parent still has to exist before its children can reference it.

Baseline upserts ensure second run yields `{ created: 0 }` for each unit unless new reference data is added. Demo units skip creating duplicates using slug / unique lookups.

Versioned review workflow fixtures additionally match each intended snapshot against native Payload versions before
updating. This preserves the same moderation, appeal, response, and withdrawal sequence across repeated full demo
runs and partial-history retries.

## Group-access acceptance dataset

The demo plan creates two private groups before resolving clinic memberships. It reuses existing clinic, doctor,
treatment and review stable IDs; it does not create another copy of those source records. All demo clinics explicitly
have approved Dashboard participation. Bosphorus remains publicly unpublished (`status: pending`), independently of its
private participation.

| Group or scope | Existing clinic fixtures | Acceptance role |
| --- | --- | --- |
| `seed-group-coastal` — Coastal Acceptance Group | Istanbul Smile Center (`aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`), Bosphorus Aesthetic Hospital (`seed-clinic-istanbul-bosphorus`), Izmir Coast Dental and Derm (`seed-clinic-izmir-coast`) | Three distinguishable selectable clinics, including one unpublished member |
| `seed-group-capital` — Capital Acceptance Group | Ankara Harmony Dental Clinic (`seed-clinic-ankara-harmony`) | Foreign group for the Coastal manager and destination for a membership move |
| Independent | Antalya MedVista Clinic (`seed-clinic-antalya-medvista`); the other ungrouped demo clinics remain independent | Local access without a group |

The registered `clinicGroups` seed unit runs as the existing persisted platform seed operator. Both clinic import passes
use that operator. A required nullable relation mapping treats an explicit null as independent; a supplied unresolved
group reference skips the clinic and reports a warning. A missing group never creates an unintended independent clinic.
Existing group membership changes still require the approved transfer/detachment command. Reseeding after a deliberate
move reports the conflicting write as a failure and retains the current group rather than silently restoring the fixture.
Resolve that scenario through the ordinary operator workflow, or run the separately authorized demo reset.

Demo reset retains groups, their IDs, and all protected principals. It therefore retains immutable personal invitation
origins that name the original group. The existing reset revokes local clinic assignments before replacing clinics;
group assignments keep their group reference while current eligibility derives the newly created clinics. No reset or
seed writes readiness, original completion evidence, invitation origin, provider identity or passwords. Group fixtures
are upserted by stable ID, so repeated setup preserves their database IDs.

`src/endpoints/seed/data/demo/groupAccessScenarios.json` is a seed-only acceptance descriptor, not a collection import or
an account-activation source. Its stable IDs must be resolved to current Payload IDs; they never become runtime route IDs
or grants. The two persona descriptors refer to private operator configuration names
`FMD_ACCEPTANCE_COASTAL_MANAGER_EMAIL` and `FMD_ACCEPTANCE_CAPITAL_MANAGER_EMAIL`. The seed does not read these values or
reserve those email addresses. It creates no clinic staff row that could collide with the trusted invitation workflow.

After separate environment authorization, use the existing Clinic Group Admin personal invitation control for one person
per group. Complete the environment-specific trusted invitation and password-selection flow before attempting clinic
work. The Capital persona can first exercise incomplete activation, then finish the same invitation; do not erase an
activated person's proof to manufacture an invalid case. Existing people require the ordinary assignment/lifecycle
workflow if the personal invitation command reports a conflict. Keep all contact values and credentials outside fixtures,
logs and shared artifacts. A descriptor, demo staff row or manually assigned scope does not establish a usable identity.

Use the Coastal persona sequentially for isolated manager, local and unassigned scenarios; the ordinary complete
assignment replacement preserves its original evidence. Restore its intended group assignment before the next manager
scenario. This keeps the dataset at two intended people without merging independently observable outcomes.

| Descriptor scenario | Authorized acceptance operation and observation |
| --- | --- |
| Multiple clinics / unpublished participation | Fresh login lists the three Coastal clinics; the unpublished Bosphorus clinic remains absent from public discovery. |
| Local within group / independent local | Assign the same activated person locally to Istanbul Smile or Antalya MedVista. The current bootstrap contains only that clinic; foreign targets deny access. |
| Last-used fallback | Store a preference, sign out, change eligibility or assignment, then start a fresh session. Validate initial-entry fallback. Confirmed loss during active use must instead require explicit recovery selection. |
| Zero eligible clinics / revocation | Replace the assignment with unassigned. Fresh bootstrap is approved with no clinics; prior clinic operations deny access. |
| Membership movement | Transfer Izmir Coast from Coastal to Capital through the existing native command. Coastal loses it immediately; a current local assignment to that clinic survives. Restore through the same command. |
| Invalid activation | Before completing the Capital invitation, verify no clinic content is authorized. Complete its trusted flow afterward. |
| Draft protection | Use the existing editor to create an unsaved draft, then exercise normal switching and confirmed access loss. Validate explicit save/discard or restricted discard and no draft under the destination. |
| Exact notification target | Use the descriptor's existing clinic/review pairs. After separately qualified notification capture, produce a new ordinary event through its source workflow and open that exact target; foreign/missing targets create no acknowledgement. |
| Per-clinic reporting | Switch between current authorized clinic IDs and inspect the real scoped reporting responses. Do not inject analytics counts or treat missing external measurements as a seeded metric. |

The descriptor's doctor/review references resolve to the named clinic in data-integrity checks. Existing source workflows
create drafts and notification events; the seed does not insert fabricated activation evidence, notification occurrences,
receipts or analytics. Source capture/delivery qualification remains a separate prerequisite.

The cache decision is `public-cached`: demo clinic publication and existing public source records use the established
`operational-scaling` import context (`disableRevalidate`) and the existing terminal `seed-final-flush` planner/executor.
Clinic/detail/listing/discovery tags retain their current owners and bounded paths. Groups and persona descriptors remain
private-live and add no public tags, route family or invalidation mechanism. Production still accepts baseline reference
seeding only and rejects every demo/reset/retry/queue path under its existing policy.

Repository tests cover queue ordering/operator binding, nullable required references, fixture ownership, protected reset
regressions and Production rejection. Native seed lifecycle coverage checks stable ID reuse, retained activated principal
state and visible membership drift. Local deterministic results do not prove hosted provisioning, Preview login,
authorized Preview reads or complete feature acceptance; record those observations only after the separately authorized
operator workflow has run.

## Baseline Seed Units

### 1. Platform Content Media
**Data Source**: `src/endpoints/seed/data/baseline/platformContentMedia.json`
**Purpose**: Uploads baseline media used by curated CMS content.
- **Landing media**: Hero, feature, process, team, and testimonial images are uploaded as `platformContentMedia` before globals run.
- **Requirement**: This unit needs a platform user for media attribution. If it cannot run, `landingPages` global import fails instead of saving missing required images.

### 2. Globals (Header/Footer Navigation and Landing Pages)
**Module**: `src/endpoints/seed/utils/import-globals.ts`
**Purpose**: Seeds deterministic navigation structure plus CMS-managed landing content.
- **Header**: For Clinics, Compare Clinics, Blog
- **Footer**: About, Contact, Compare Clinics, For Clinics, Register Your Clinic, Staff Login, Blog, Privacy Policy, Imprint
- **Landing pages**: `/`, `/about`, and `/partners/clinics` use `landingPages`; seed data stores media `*StableId` helpers that resolve to uploaded `platformContentMedia` IDs before `updateGlobal`.
- **Implementation**: The importer updates the configured globals through Payload and reports the number of successful updates, warnings, and failures.

### 3. Medical Specialties
**Data Source**: `src/endpoints/seed/data/baseline/medicalSpecialties.json`
**Purpose**: Curated L1/L2 taxonomy for landing navigation and treatment mapping.
- **L1 root categories**: Dental; Eye Care; Hair Restoration; Dermatology; Plastic Surgery
- **L2 families**: Dental Implants; Orthodontics; Cosmetic Dentistry; Restorative Dentistry; Lens Surgery; Laser Vision Correction; Cataract Surgery; Cornea; Scalp Hair Transplant; Facial Hair Transplant; Hair Loss Therapy; Injectables; Skin Conditions; Laser Dermatology; Facial Surgery; Breast Surgery; Body Contouring
- **Implementation**: Two-pass upsert (L1 first, then L2 with `parentSpecialty` references)
- **Feature images**: Specialty images are seeded through baseline `platformContentMedia` and attached in a second specialty pass when a platform user is available for media attribution.
- **Asset preparation**. Keep the high-quality source images and use `pnpm images:optimize` when an export exceeds the [media upload limit](./integrations/storage.md#hosted-object-limits) or needs a reproducible seed variant. Payload generates the image sizes and Next/Image handles browser delivery. Local development seeds into S3Mock.

#### Specialty Image Optimization Workflow
- Default preset for category or taxonomy imagery: `pnpm images:optimize -- --input src/endpoints/seed/assets/baseline/medical-specialties --output tmp/medical-specialties --preset category`
- Recommended defaults for category imagery:
  - format: `webp`
  - max width: `1600`
  - start quality: `88`
  - minimum quality floor for explicit degradation: `82`
  - target byte budget: `700000`
- The optimizer fails rather than silently reducing quality or width. Pass `--allow-degrade` only when the visual tradeoff is explicit.
- If you need a larger editorial, landing-process, team, testimonial, or hero asset, use the matching preset and/or override width and byte budget explicitly.
- See `docs/frontend/image-pipeline.md` for the Payload, optimizer, and Next/Image ownership model.

#### Medical Specialties Permitting
- Entries are included only after professional review; the curated repo seed JSON is the technical source of truth.
- Permitting means an entry is approved only when it exists in `medicalSpecialties.json`.
- Only levels 1 and 2 are allowed in `medical-specialties`; each L2 must map to exactly one L1 parent.
- Level-3 candidates are excluded from this collection and moved to follow-up treatment curation ([management#68](https://github.com/findmydoc-platform/management/issues/68)).
- Entries marked as optional or deleted in source curation (for example `Hollywood Smile`, `Female Hair Transplant`, or deleted duplicates) are excluded from baseline seeds.
- No algorithmic L3 detection is used in runtime code; curation happens before seeding.

### 4. Accreditations
**Data Source**: `src/endpoints/seed/data/baseline/accreditations.json`
**Purpose**: Healthcare quality certifications that clinics can hold.
- **Included**: JCI, ISO 9001, TEMOS, ACHS, and additional common accreditations (with country, abbreviation, description)
- **Implementation**: Upsert by `abbreviation` (unique); descriptions stored as rich text

### 5. Countries & Cities
**Data Sources**:
- `src/endpoints/seed/data/baseline/countries.json`
- `src/endpoints/seed/data/baseline/cities.json`
**Purpose**: Geographic reference data for medical tourism.
- **Countries**: Türkiye (ISO codes, language, currency)
- **Türkiye Cities**: Istanbul, Ankara, Izmir, Antalya, Bursa
- **Implementation**: Countries first, then cities with country references; demo clinics map both address relationships through stable IDs

### 6. Treatments
**Data Source**: `src/endpoints/seed/data/baseline/treatments.json`
**Purpose**: Canonical list of medical treatments for platform relationships.
- **Included**: Catalog across Dental, Eye Care, Hair Restoration, Plastic Surgery, and Dermatology
- **Implementation**: Depends on medical specialties; maps each treatment to an existing subcategory and maintains idempotent upserts
- **Dependencies**: Medical specialties must be seeded first

### 7. Tags
**Data Source**: `src/endpoints/seed/data/baseline/tags.json`
**Purpose**: Content taxonomy for posts, clinics, and treatments.
- **Included**: Safety, Recovery, Costs, Technology, Accreditation
- **Implementation**: Simple upsert with auto-generated slugs

### 8. Categories
**Data Source**: `src/endpoints/seed/data/baseline/categories.json`
**Purpose**: Blog post categorization system.
- **Included**: Health & Wellness, Medical Tourism, Clinic Reviews
- **Implementation**: Simple upsert with auto-generated slugs

## Asset Layout
Seed assets stay under the same root and are separated by dataset:

- `src/endpoints/seed/assets/baseline/**` for baseline media
- `src/endpoints/seed/assets/demo/**` for demo media

This keeps assets side-by-side while making baseline and demo ownership explicit.

When removing an image from a seed dataset, also account for its existing Payload record and storage files.
Removing the code entry does not delete previously uploaded objects. Check remaining references before retiring the
record, and arrange targeted removal of obsolete originals and generated variants through the media lifecycle.
The reset does not automatically discover or clean up images removed from seed datasets.

## Adding a New Seed Unit
1. Create function `seed<Domain>` (or `seed<Domain>Demo`) returning `{ created, updated }`.
2. Add it to `baselineSeeds` or `demoSeeds` array preserving order.
3. (Demo) Ensure uniqueness guard to avoid duplicates.
4. (Baseline) Use `upsertByUniqueField` or deterministic update.
5. Add JSDoc and update this doc.
6. Run `pnpm payload migrate:create <name>` then `pnpm payload migrate` if schema changes were involved.

## Run State
Seed runs are persisted in Payload KV:

- `seed:run:<runId>` stores the full run snapshot, job records, and append-only logs.
- `seed:active` stores the currently active run id.
- `seed:latest` stores the most recent run id for the dashboard view.

## Related Docs
- `src/endpoints/seed/utils/plan.ts` – baseline/demo unit ordering
- `src/endpoints/seed/baseline/run-baseline.ts` – baseline orchestration
- `src/endpoints/seed/demo/run-demo.ts` – demo orchestration

## Decisions
* Tiered error policy confirmed (baseline fail‑fast, demo aggregate)
* No retry layer (transparent failures; simplicity prioritized)
* Before/after counts exposed for demo reset verification

## Future Work
* Optional additional demo units (pages/forms) if required (create follow-up issue)
* Revisit chunk sizing and queue tuning once a long-term seed/data strategy is defined
* Integration tests for partial / failed demo scenarios

## Developer Dashboard Seeding Widget
The admin dashboard exposes a **Developer seeding** widget backed by the endpoints above.

Buttons:
* Seed Baseline – Starts a queued baseline run. The reset confirmation is available to platform users outside production.
* Seed Demo (Reset) – Clears demo collections and then starts a queued demo run. Disabled in production. Requires platform user.
* Auto-refresh – Re-fetches the current run snapshot using the stored `runId` while a run is active.
* Copy Logs / Export `.log` / Export `.json` – Client-side utilities for sharing run output.

Statuses:
* queued – Jobs are queued but not yet started.
* running – At least one job is active.
* completed – All jobs succeeded.
* partial – At least one job failed, others completed or were skipped.
* failed – No job completed successfully.
* cancelled – Remaining queued jobs were cancelled after a fail-fast stop.

Metrics:
* Progress bar: completed jobs / total jobs.
* Units: per-job created / updated counts (shown as summary cards above the log console).
* Log console: append-only stream with `INFO`, `WARN`, and `ERROR` lines.
* Stored state: only the active `runId` is kept in the browser; the job list is restored from the server on reload.

Hosted behavior:
* Baseline seed execution is enabled in production.
* Demo seed execution is blocked in production.
* The dashboard remains the operator-facing entrypoint in preview and production.
* Runtime safety policy remains enforced server-side (baseline reset blocked in production; demo and demo reset blocked in production).

Security / Roles:
* Only platform users can invoke endpoints.
* Non-platform users see a hint-only widget view (no actions, no log output).

Error visibility:
* Job errors are appended to the log console and remain visible after reload.
* No automatic retry is performed.

Developer notes:
* UI reads the latest or requested run via `GET /api/seed`.
* The browser stores the active `runId` only; the job list and logs are reconstructed from the server on reload.
