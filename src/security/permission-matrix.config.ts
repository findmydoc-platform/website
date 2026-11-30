/**
 * Permission Matrix – Single Source of Truth
 *
 * This file defines, in a typed and well documented format, the access expectations
 * for every Payload collection in the project. The goal is to maintain one
 * deterministic configuration that tooling, automated tests, and the markdown
 * documentation can all derive from.
 *
 * How to use this file:
 * - Update the structures below when access behaviour changes or a new
 *   collection/role is introduced.
 * - Run `pnpm matrix:derive` afterwards to regenerate the derived JSON snapshot
 *   and the printable markdown table.
 * - Run `pnpm matrix:verify` (or `pnpm check`) to ensure the implemented access
 *   rules and documentation stay aligned with this configuration.
 */

export type AccessType = 'platform' | 'anyone' | 'published' | 'conditional'

export interface AccessExpectation {
  /**
   * High-level classification used by tests and tooling to assert behaviour.
   * - `platform`: unrestricted platform-staff access.
   * - `anyone`: available to everyone without authentication.
   * - `published`: world readable, but only when the entry is published/approved.
   * - `conditional`: requires additional checks (see `details`).
   */
  type: AccessType
  /** Human readable explanation of the conditional behaviour or scope. */
  details?: string
}

export interface OperationMatrix {
  create?: AccessExpectation
  read: AccessExpectation
  update?: AccessExpectation
  delete?: AccessExpectation
  admin?: AccessExpectation
  readVersions?: AccessExpectation
}

export type OperationKey = keyof OperationMatrix

export type UserType = 'platform' | 'clinic' | 'patient' | 'anonymous'

export type ConditionalScenarioKind =
  // Always false: access should consistently return false regardless of user context.
  | 'always-false'
  // Clinic reads: current eligible clinics for clinic staff, approved public records for public users.
  | 'clinic-approved'
  // Clinic scope: response must scope by clinic identifier for non-platform users.
  | 'clinic-scope'
  | 'clinic-source-public'
  // Clinic staff update: clinic staff can target only their own profile; field access protects authorization data.
  | 'clinic-staff-update'
  // Patient scope: restricts non-platform reads/writes to documents owned by the patient user.
  | 'patient-scope'
  // Patient update self: patient boolean response should reflect whether they target their own record.
  | 'patient-update-self'
  // Role allow: only explicitly listed roles receive boolean true, others false.
  | 'role-allow'
  // Platform staff role: platform users need a specific PlatformStaff role, modeled in focused tests.
  | 'platform-staff-role'
  // Clinic media create: ensure clinic uploads are allowed solely when payload data references the staff clinic.
  | 'clinic-media-create'
  // Doctor media create: clinic staff result depends on doctor ownership; others denied.
  | 'doctor-media-create'
  // User profile media own: expect filters tying asset ownership back to the requesting user.
  | 'user-profile-media-own'
  // User profile media create: clinic/patient uploads must target their own profile relation.
  | 'user-profile-media-create'
  // Clinic gallery read: non-platform users must receive a filter enforcing the clinic scope for gallery access.
  | 'clinic-gallery-read'
  // Doctor public state: clinic staff also see their own inactive doctors; everyone else sees active doctors only.
  | 'clinic-or-active'
  // Review visibility: clinic staff see approved reviews for their clinic; public users see all approved reviews.
  | 'clinic-approved-review'
  // Review response visibility: clinic staff see their own workflow; public users see only the public projection.
  | 'clinic-public-response'

export interface ConditionalScenarioMeta {
  kind: ConditionalScenarioKind
  path?: string
  value?: string
  allow?: UserType[]
  statusPath?: string
}

export interface PublishedMeta {
  field?: string
  value?: string
  filters?: Partial<Record<UserType, unknown>>
}

export interface CollectionMeta {
  published?: PublishedMeta
  conditional?: Partial<Record<OperationKey, ConditionalScenarioMeta>>
}

export interface MatrixRow {
  /** Payload collection slug */
  slug: string
  /** Display name used in documentation */
  displayName: string
  /**
   * Expected permissions for each CRUD/admin action. The config deliberately
   * mirrors the shape consumed by the Vitest permission suite so that the same
   * data drives both documentation and automated verification.
   */
  operations: OperationMatrix
  /** Optional notes shown in documentation. */
  notes?: string
  /** Optional metadata powering automated verification helpers. */
  meta?: CollectionMeta
}

export interface PermissionMatrix {
  version: string
  source: string
  collections: Record<string, MatrixRow>
}

export const permissionMatrix: PermissionMatrix = {
  version: '1.0.0',
  source: 'src/security/permission-matrix.config.ts',
  collections: {
    imports: {
      slug: 'imports',
      displayName: 'Imports',
      operations: {
        create: { type: 'platform' },
        read: { type: 'platform' },
        update: { type: 'conditional', details: 'disabled for direct writes; plugin lifecycle only' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          update: { kind: 'always-false' },
        },
      },
      notes: 'Import jobs and custom endpoints are restricted to platform staff',
    },
    exports: {
      slug: 'exports',
      displayName: 'Exports',
      operations: {
        create: { type: 'platform' },
        read: { type: 'platform' },
        update: { type: 'conditional', details: 'disabled for direct writes; plugin lifecycle only' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          update: { kind: 'always-false' },
        },
      },
      notes: 'Export jobs, previews, and downloads are restricted to platform staff',
    },
    forms: {
      slug: 'forms',
      displayName: 'Forms',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Public form definitions with platform-only management',
    },
    'form-submissions': {
      slug: 'form-submissions',
      displayName: 'Form Submissions',
      operations: {
        create: { type: 'anyone' },
        read: { type: 'platform' },
        update: { type: 'conditional', details: 'disabled for direct writes' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          update: { kind: 'always-false' },
        },
      },
      notes: 'Public create path with platform-only read and delete access; direct updates are disabled',
    },
    redirects: {
      slug: 'redirects',
      displayName: 'Redirects',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Public redirect rules with platform-only management',
    },
    'payload-mcp-api-keys': {
      slug: 'payload-mcp-api-keys',
      displayName: 'MCP API Keys',
      operations: {
        create: { type: 'conditional', details: 'current platform admin role only' },
        read: { type: 'conditional', details: 'current platform admin role only' },
        update: { type: 'conditional', details: 'current platform admin role only' },
        delete: { type: 'conditional', details: 'current platform admin role only' },
        admin: { type: 'conditional', details: 'current platform admin role only' },
      },
      meta: {
        conditional: {
          create: { kind: 'platform-staff-role' },
          read: { kind: 'platform-staff-role' },
          update: { kind: 'platform-staff-role' },
          delete: { kind: 'platform-staff-role' },
          admin: { kind: 'platform-staff-role' },
        },
      },
      notes:
        'Only current platform administrators manage keys. Clinic onboarding grants are individually opt-in and retain the applicable Payload permissions of the key owner. Existing grants, owner binding and disabled unlock remain enforced.',
    },
    platformStaff: {
      slug: 'platformStaff',
      displayName: 'PlatformStaff',
      operations: {
        create: { type: 'conditional', details: 'disabled API create; managed via provisioning' },
        read: { type: 'platform' },
        update: { type: 'platform' },
        delete: { type: 'conditional', details: 'disabled API delete; managed via provisioning' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          delete: { kind: 'always-false' },
        },
      },
      notes:
        'Platform staff review safe identity fields, edit their own profile image using their own media, and manage roles; identity bindings and create/delete remain provisioning-only',
    },
    clinicStaff: {
      slug: 'clinicStaff',
      displayName: 'ClinicStaff',
      operations: {
        create: { type: 'conditional', details: 'disabled API create; managed via provisioning' },
        read: { type: 'conditional', details: 'platform full + clinic own clinic' },
        update: {
          type: 'conditional',
          details:
            'platform + own profile only when staff and clinic are access-ready; clinic, lifecycle, identity, and sync fields are system/platform controlled',
        },
        delete: { type: 'conditional', details: 'disabled API delete; managed via provisioning' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'clinic-scope', path: 'clinic' },
          update: { kind: 'clinic-staff-update', path: 'id' },
          delete: { kind: 'always-false' },
        },
      },
      notes:
        'Platform staff manage assignment and lifecycle. Approved, synced staff with private password evidence can read their participation-approved clinic. The MCP onboarding workflow owns the pending first account and its identity fields. Invitation authorization is private and immutable. Identity binding, auth sync and create/delete remain provisioning-only.',
    },
    patients: {
      slug: 'patients',
      displayName: 'Patients',
      operations: {
        create: { type: 'platform' },
        read: { type: 'conditional', details: 'platform full + patient own profile' },
        update: { type: 'conditional', details: 'platform full + own profile only' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          read: { kind: 'patient-scope', path: 'id' },
          update: { kind: 'patient-update-self' },
        },
      },
      notes: 'Patients can update own profile; no self-create/delete',
    },
    posts: {
      slug: 'posts',
      displayName: 'Posts',
      operations: {
        create: { type: 'platform' },
        read: { type: 'published', details: 'requested locale only' },
        readVersions: { type: 'platform' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Public reads require publication in the requested locale. Platform staff can read drafts and versions.',
    },
    pages: {
      slug: 'pages',
      displayName: 'Pages',
      operations: {
        create: { type: 'platform' },
        read: { type: 'published', details: 'requested locale only' },
        readVersions: { type: 'platform' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Public reads require publication in the requested locale. Platform staff can read drafts and versions.',
    },
    doctors: {
      slug: 'doctors',
      displayName: 'Doctors',
      operations: {
        create: { type: 'conditional', details: 'platform full + clinic allowed (hook assigns clinic ownership)' },
        read: { type: 'conditional', details: 'platform all + current eligible clinic scope + public active doctors' },
        update: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
        delete: { type: 'platform' },
        admin: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'clinic'] },
          read: { kind: 'clinic-source-public', path: 'clinic', statusPath: 'active' },
          update: { kind: 'clinic-scope', path: 'clinic' },
          admin: { kind: 'clinic-scope', path: 'clinic' },
        },
      },
      notes:
        'Platform RWDA, including targetless permanent cleanup of trashed clinicless doctors in an active native transaction; clinic RWA current eligible local/group clinics including inactive doctors; public active doctors; averageRating is computed-only; native deletion dependencies remain enforced',
    },
    clinicGroups: {
      slug: 'clinicGroups',
      displayName: 'ClinicGroups',
      operations: {
        create: { type: 'conditional', details: 'platform admin/support only' },
        read: { type: 'conditional', details: 'platform admin/support only' },
        update: { type: 'conditional', details: 'platform admin/support only' },
        delete: { type: 'conditional', details: 'platform admin/support only; referenced groups cannot be deleted' },
        admin: { type: 'conditional', details: 'platform admin/support only' },
      },
      meta: {
        conditional: {
          create: { kind: 'platform-staff-role' },
          read: { kind: 'platform-staff-role' },
          update: { kind: 'platform-staff-role' },
          delete: { kind: 'platform-staff-role' },
          admin: { kind: 'platform-staff-role' },
        },
      },
      notes:
        'Private group metadata; only persisted platform admin/support roles manage groups. Clinic references block deletion.',
    },
    clinics: {
      slug: 'clinics',
      displayName: 'Clinics',
      operations: {
        create: { type: 'conditional', details: 'platform admin/support only' },
        read: { type: 'conditional', details: 'clinic current eligible assignment, public approved, platform all' },
        update: { type: 'conditional', details: 'platform full + clinic own profile only' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'platform-staff-role' },
          read: { kind: 'clinic-approved', path: 'status', value: 'approved' },
          update: { kind: 'clinic-scope', path: 'id' },
        },
      },
      notes:
        'Platform admin/support create. Platform staff manage profiles and ordinary deletion. Clinic staff read and update their current eligible assignment. Public readers see approved clinics. Average ratings are computed. Hooks block trash and hard delete while MCP onboarding is submitted. The workflow owns participation decisions and the first contact. Generic MCP responses omit the internal primary contact while the linked application is submitted. Native reads and generic MCP query predicates keep their existing authorization. Payload Admin owns public status for staged profiles.',
    },
    doctorspecialties: {
      slug: 'doctorspecialties',
      displayName: 'DoctorSpecialties',
      operations: {
        create: {
          type: 'conditional',
          details: 'platform full + clinic allowed (hook enforces doctor clinic ownership)',
        },
        read: { type: 'conditional', details: 'current eligible clinic doctors for staff; public read for others' },
        update: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
        delete: { type: 'platform' },
        admin: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'clinic'] },
          read: { kind: 'clinic-source-public', path: 'doctor.clinic' },
          update: { kind: 'clinic-scope', path: 'doctor.clinic' },
          admin: { kind: 'clinic-scope', path: 'doctor.clinic' },
        },
      },
      notes: 'Platform RWDA, clinic RWA own clinic, patients/anonymous R',
    },
    doctortreatments: {
      slug: 'doctortreatments',
      displayName: 'DoctorTreatments',
      operations: {
        create: {
          type: 'conditional',
          details: 'platform full + clinic allowed (hook enforces doctor clinic ownership)',
        },
        read: { type: 'conditional', details: 'current eligible clinic doctors for staff; public read for others' },
        update: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
        delete: { type: 'platform' },
        admin: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'clinic'] },
          read: { kind: 'clinic-source-public', path: 'doctor.clinic' },
          update: { kind: 'clinic-scope', path: 'doctor.clinic' },
          admin: { kind: 'clinic-scope', path: 'doctor.clinic' },
        },
      },
      notes: 'Platform RWDA, clinic RWA own clinic, patients/anonymous R',
    },
    clinictreatments: {
      slug: 'clinictreatments',
      displayName: 'ClinicTreatments',
      operations: {
        create: { type: 'conditional', details: 'platform full + clinic allowed (hook assigns clinic ownership)' },
        read: {
          type: 'conditional',
          details: 'platform all + current eligible clinic offerings + public active offerings',
        },
        update: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
        delete: { type: 'platform' },
        admin: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'clinic'] },
          read: { kind: 'clinic-source-public', path: 'clinic', statusPath: 'active' },
          update: { kind: 'clinic-scope', path: 'clinic' },
          admin: { kind: 'clinic-scope', path: 'clinic' },
        },
      },
      notes:
        'Platform RWDA; clinic RWA current eligible local/group clinics including inactive offerings; public active offerings; clinic staff cannot delete records or edit the master catalogue',
    },
    favoriteclinics: {
      slug: 'favoriteclinics',
      displayName: 'FavoriteClinics',
      operations: {
        create: { type: 'conditional', details: 'platform full + patient own list' },
        read: { type: 'conditional', details: 'platform full + patient own list' },
        update: { type: 'conditional', details: 'platform full + patient own list' },
        delete: { type: 'conditional', details: 'platform full + patient own list' },
        admin: { type: 'conditional', details: 'platform full + patient own list' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'patient'] },
          read: { kind: 'patient-scope', path: 'patient' },
          update: { kind: 'patient-scope', path: 'patient' },
          delete: { kind: 'patient-scope', path: 'patient' },
          admin: { kind: 'patient-scope', path: 'patient' },
        },
      },
      notes: 'Hidden from Payload Admin. Platform retains data access; patients manage only their own list.',
    },
    reviews: {
      slug: 'reviews',
      displayName: 'Reviews',
      operations: {
        create: { type: 'conditional', details: 'platform full + patient create only' },
        read: {
          type: 'conditional',
          details: 'platform all + clinic own approved state + public visible projection',
        },
        readVersions: { type: 'platform' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'patient'] },
          read: { kind: 'clinic-approved-review' },
        },
      },
      notes:
        'Platform RWDA moderation and raw version history, patients W create own pending reviews only, clinic staff R own approved sanitized state, public R active visible projection; unlimited immutable native versions',
    },
    reviewResponses: {
      slug: 'reviewResponses',
      displayName: 'ReviewResponses',
      operations: {
        create: { type: 'conditional', details: 'clinic staff with assigned clinic' },
        read: {
          type: 'conditional',
          details: 'platform all + clinic own workflow + public active readable-review non-blocked response projection',
        },
        readVersions: { type: 'conditional', details: 'platform all + clinic own clinic versions' },
        update: { type: 'conditional', details: 'platform full + clinic scoped to own clinic' },
        delete: { type: 'conditional', details: 'physical deletion disabled' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['clinic'] },
          read: { kind: 'clinic-public-response' },
          readVersions: { kind: 'clinic-scope', path: 'version.clinic' },
          update: { kind: 'clinic-scope', path: 'clinic' },
          delete: { kind: 'always-false' },
        },
      },
      notes:
        'One moderated response workflow per review; public reads require a non-deleted approved parent review and an approved non-blocked response; unlimited immutable native versions',
    },
    reviewAppeals: {
      slug: 'reviewAppeals',
      displayName: 'ReviewAppeals',
      operations: {
        create: { type: 'conditional', details: 'platform + clinic staff with assigned clinic' },
        read: { type: 'conditional', details: 'platform full + clinic own clinic' },
        readVersions: { type: 'conditional', details: 'platform all + clinic own clinic versions' },
        update: { type: 'platform' },
        delete: { type: 'conditional', details: 'physical deletion disabled' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'role-allow', allow: ['platform', 'clinic'] },
          read: { kind: 'clinic-scope', path: 'clinic' },
          readVersions: { kind: 'clinic-scope', path: 'version.clinic' },
          delete: { kind: 'always-false' },
        },
      },
      notes:
        'One immutable clinic appeal per approved review; platform-only lifecycle decisions; no public access; unlimited immutable native versions',
    },
    treatments: {
      slug: 'treatments',
      displayName: 'Treatments',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Master data - platform write, everyone read; averageRating is computed-only',
    },
    'medical-specialties': {
      slug: 'medical-specialties',
      displayName: 'MedicalSpecialties',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Master data - platform write, everyone read',
    },
    countries: {
      slug: 'countries',
      displayName: 'Countries',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Geographic data - platform write, everyone read',
    },
    cities: {
      slug: 'cities',
      displayName: 'Cities',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Geographic data - platform write, everyone read',
    },
    platformContentMedia: {
      slug: 'platformContentMedia',
      displayName: 'PlatformContentMedia',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Platform marketing assets - platform write, public read',
    },
    clinicMedia: {
      slug: 'clinicMedia',
      displayName: 'ClinicMedia',
      operations: {
        create: { type: 'platform' },
        read: {
          type: 'conditional',
          details: 'document read scoped; public static file read requires published media and approved clinic',
        },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          read: { kind: 'clinic-scope', path: 'clinic' },
        },
      },
      notes:
        'Clinic-owned gallery files - clinic writes use the revision-protected dashboard gallery endpoints; direct collection writes are platform-only',
    },
    clinicGalleryMedia: {
      slug: 'clinicGalleryMedia',
      displayName: 'ClinicGalleryMedia',
      operations: {
        create: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        read: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        update: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        delete: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        admin: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Retained gallery assets are unavailable through regular application and admin access',
    },
    clinicGalleryEntries: {
      slug: 'clinicGalleryEntries',
      displayName: 'ClinicGalleryEntries',
      operations: {
        create: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        read: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        update: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        delete: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
        admin: { type: 'conditional', details: 'disabled pending a new product decision and legal review' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Retained gallery stories are unavailable through regular application and admin access',
    },
    doctorMedia: {
      slug: 'doctorMedia',
      displayName: 'DoctorMedia',
      operations: {
        create: { type: 'conditional', details: 'platform full + clinic own clinic' },
        read: { type: 'conditional', details: 'served when referenced' },
        update: { type: 'conditional', details: 'platform full + clinic own clinic' },
        delete: { type: 'conditional', details: 'platform full + clinic own clinic' },
        admin: { type: 'conditional', details: 'platform full + clinic own clinic' },
      },
      meta: {
        conditional: {
          create: { kind: 'doctor-media-create' },
          read: { kind: 'clinic-scope', path: 'clinic' },
          update: { kind: 'clinic-scope', path: 'clinic' },
          delete: { kind: 'clinic-scope', path: 'clinic' },
          admin: { kind: 'clinic-scope', path: 'clinic' },
        },
      },
      notes:
        'Platform full; doctor images require matching stored-clinic and current doctor-clinic ownership within the eligible local/group scope; doctor ownership is immutable',
    },
    userProfileMedia: {
      slug: 'userProfileMedia',
      displayName: 'UserProfileMedia',
      operations: {
        create: { type: 'conditional', details: 'platform full + user own profile (auto owner when omitted)' },
        read: { type: 'conditional', details: 'platform full + staff profiles in own clinic + patient own' },
        update: { type: 'conditional', details: 'platform full + user own profile' },
        delete: { type: 'conditional', details: 'platform full + user own profile' },
        admin: { type: 'platform' },
      },
      meta: {
        conditional: {
          create: { kind: 'user-profile-media-create' },
          read: { kind: 'user-profile-media-own' },
          update: { kind: 'user-profile-media-own' },
          delete: { kind: 'user-profile-media-own' },
        },
      },
      notes: 'User & patient avatars - self or platform management; owner + createdBy auto-stamped for requesters',
    },
    tags: {
      slug: 'tags',
      displayName: 'Tags',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Supporting data - platform write, everyone read',
    },
    categories: {
      slug: 'categories',
      displayName: 'Categories',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Supporting data - platform write, everyone read',
    },
    accreditation: {
      slug: 'accreditation',
      displayName: 'Accreditation',
      operations: {
        create: { type: 'platform' },
        read: { type: 'anyone' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes: 'Supporting data - platform write, everyone read',
    },
    clinicApplications: {
      slug: 'clinicApplications',
      displayName: 'ClinicApplications',
      operations: {
        create: { type: 'platform' },
        read: { type: 'platform' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      notes:
        'Public submissions use the controlled API route and native review. Hooks protect MCP source, intake, decision and linked records from generic writes or deletion. MCP decisions require the current application revision. Approval of an existing account also requires staff assignment authority.',
    },
    clinicProfileDrafts: {
      slug: 'clinicProfileDrafts',
      displayName: 'ClinicProfileDrafts',
      operations: {
        create: { type: 'conditional', details: 'dedicated profile commands only' },
        read: { type: 'conditional', details: 'dedicated profile commands only' },
        update: { type: 'conditional', details: 'dedicated profile commands only' },
        delete: { type: 'conditional', details: 'dedicated profile commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Private active clinic profile drafts; generic access is denied for all roles. The tenant-scoped Clinic Dashboard service owns draft operations.',
    },
    patientClinicInquiries: {
      slug: 'patientClinicInquiries',
      displayName: 'PatientClinicInquiries',
      operations: {
        create: { type: 'conditional', details: 'dedicated inquiry commands only' },
        read: { type: 'conditional', details: 'dedicated inquiry commands only' },
        update: { type: 'conditional', details: 'dedicated inquiry commands only' },
        delete: { type: 'conditional', details: 'dedicated inquiry commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Inquiry aggregate; patient and clinic access uses actor-bound, tenant-checked commands instead of generic collection routes',
    },
    inquiryConversations: {
      slug: 'inquiryConversations',
      displayName: 'InquiryConversations',
      operations: {
        create: { type: 'conditional', details: 'dedicated inquiry commands only' },
        read: { type: 'conditional', details: 'dedicated inquiry commands only' },
        update: { type: 'conditional', details: 'dedicated inquiry commands only' },
        delete: { type: 'conditional', details: 'dedicated inquiry commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Private inquiry grouping; all access uses checked inquiry communication commands',
    },
    inquiryMessages: {
      slug: 'inquiryMessages',
      displayName: 'InquiryMessages',
      operations: {
        create: { type: 'conditional', details: 'dedicated inquiry commands only' },
        read: { type: 'conditional', details: 'dedicated inquiry commands only' },
        update: { type: 'conditional', details: 'immutable after command creation' },
        delete: { type: 'conditional', details: 'retention workflow only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Immutable private external messages; patient and clinic projections use checked commands',
    },
    inquiryInternalNotes: {
      slug: 'inquiryInternalNotes',
      displayName: 'InquiryInternalNotes',
      operations: {
        create: { type: 'conditional', details: 'dedicated clinic inquiry commands only' },
        read: { type: 'conditional', details: 'dedicated clinic inquiry commands only' },
        update: { type: 'conditional', details: 'immutable after command creation' },
        delete: { type: 'conditional', details: 'retention workflow only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Clinic-only immutable notes; patient projections never include this collection',
    },
    inquiryAttachments: {
      slug: 'inquiryAttachments',
      displayName: 'InquiryAttachments',
      operations: {
        create: { type: 'conditional', details: 'dedicated actor-bound attachment commands only' },
        read: { type: 'conditional', details: 'reauthorized download and preview commands only' },
        update: { type: 'conditional', details: 'dedicated attachment lifecycle commands only' },
        delete: { type: 'conditional', details: 'cleanup and retention workflows only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Private files with actor, inquiry, tenant, state, and current authorization checks on every operation',
    },
    inquiryReadPositions: {
      slug: 'inquiryReadPositions',
      displayName: 'InquiryReadPositions',
      operations: {
        create: { type: 'conditional', details: 'dedicated actor-bound read-position commands only' },
        read: { type: 'conditional', details: 'projected through inquiry reads only' },
        update: { type: 'conditional', details: 'dedicated actor-bound read-position commands only' },
        delete: { type: 'conditional', details: 'retention workflow only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Personal unread state; callers cannot choose another reader or clinic',
    },
    inquiryAuditEvents: {
      slug: 'inquiryAuditEvents',
      displayName: 'InquiryAuditEvents',
      operations: {
        create: { type: 'conditional', details: 'dedicated inquiry commands only' },
        read: { type: 'conditional', details: 'safe clinic timeline projection only' },
        update: { type: 'conditional', details: 'immutable after command creation' },
        delete: { type: 'conditional', details: 'retention workflow only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Immutable private audit facts without copied message or note content',
    },
    inquiryModerationCases: {
      slug: 'inquiryModerationCases',
      displayName: 'InquiryModerationCases',
      operations: {
        create: { type: 'conditional', details: 'dedicated participant report commands only' },
        read: { type: 'conditional', details: 'capability-checked and audited moderation projection only' },
        update: { type: 'conditional', details: 'dedicated moderation and appeal commands only' },
        delete: { type: 'conditional', details: 'retention workflow only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Private moderation cases; participant reports, additive moderation capability, audited scope expansion, and one appeal use dedicated commands',
    },
    inquiryModerationEvents: {
      slug: 'inquiryModerationEvents',
      displayName: 'InquiryModerationEvents',
      operations: {
        create: { type: 'conditional', details: 'dedicated moderation commands only' },
        read: { type: 'conditional', details: 'audited moderation service only' },
        update: { type: 'conditional', details: 'immutable after command creation' },
        delete: { type: 'conditional', details: 'retention workflow only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Immutable private moderation audit facts without copied message, attachment, or note content',
    },
    inquiryRetentionPolicies: {
      slug: 'inquiryRetentionPolicies',
      displayName: 'InquiryRetentionPolicies',
      operations: {
        create: { type: 'conditional', details: 'dedicated retention policy commands only' },
        read: { type: 'conditional', details: 'server-side retention services only' },
        update: { type: 'conditional', details: 'new policy versions replace mutation of prior rules' },
        delete: { type: 'conditional', details: 'retention governance only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Versioned private rules; existing records retain their assigned policy version',
    },
    inquiryLegalHolds: {
      slug: 'inquiryLegalHolds',
      displayName: 'InquiryLegalHolds',
      operations: {
        create: { type: 'conditional', details: 'capability-checked retention commands only' },
        read: { type: 'conditional', details: 'capability-checked retention projection only' },
        update: { type: 'conditional', details: 'dedicated hold release command only' },
        delete: { type: 'conditional', details: 'legal hold records remain auditable' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Case-specific private holds with reason category, responsible function, review date, and release proof',
    },
    inquiryDeletionProofs: {
      slug: 'inquiryDeletionProofs',
      displayName: 'InquiryDeletionProofs',
      operations: {
        create: { type: 'conditional', details: 'authorized deletion commands only' },
        read: { type: 'conditional', details: 'retention service and restore barrier only' },
        update: { type: 'conditional', details: 'immutable after command creation' },
        delete: { type: 'conditional', details: 'deletion proof cannot be removed generically' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Minimal content-free proof and terminal restore barrier for authorized deletion operations',
    },
    inquiryPreparations: {
      slug: 'inquiryPreparations',
      displayName: 'InquiryPreparations',
      operations: {
        create: { type: 'conditional', details: 'authorized inquiry preparation commands only' },
        read: { type: 'conditional', details: 'origin-proved receipts or authorized patient commands only' },
        update: { type: 'conditional', details: 'trusted account binding and inquiry handoff commands only' },
        delete: { type: 'conditional', details: 'expired preparation cleanup commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Private inquiry preparations. Only the owning inquiry command can access retained content.',
    },
    inquiryCommandLocks: {
      slug: 'inquiryCommandLocks',
      displayName: 'InquiryCommandLocks',
      operations: {
        create: { type: 'conditional', details: 'active inquiry domain transactions only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'locks are never updated' },
        delete: { type: 'conditional', details: 'owning inquiry transaction release only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Ephemeral private lock records created and released inside one serializable domain transaction',
    },
    reviewReports: {
      slug: 'reviewReports',
      displayName: 'Review reports',
      operations: {
        create: { type: 'conditional', details: 'patient report command only' },
        read: { type: 'platform' },
        update: { type: 'platform' },
        delete: { type: 'platform' },
        admin: { type: 'platform' },
      },
      meta: { conditional: { create: { kind: 'always-false' } } },
      notes: 'Platform staff can process reports. Report content and reporter identity remain private.',
    },
    reviewPublicationTransitions: {
      slug: 'reviewPublicationTransitions',
      displayName: 'ReviewPublicationTransitions',
      operations: {
        create: { type: 'conditional', details: 'private review source transactions only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'immutable source facts' },
        delete: { type: 'conditional', details: 'immutable source facts' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Immutable scalar source evidence survives native review deletion without retaining patient or review content',
    },
    reviewDecisionTransitions: {
      slug: 'reviewDecisionTransitions',
      displayName: 'ReviewDecisionTransitions',
      operations: {
        create: { type: 'conditional', details: 'private review decision source transactions only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'immutable source facts' },
        delete: { type: 'conditional', details: 'immutable source facts' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Immutable scalar review decision evidence without review text or moderation reasons',
    },
    clinicNotificationOccurrences: {
      slug: 'clinicNotificationOccurrences',
      displayName: 'ClinicNotificationOccurrences',
      operations: {
        create: { type: 'conditional', details: 'private notification domain transactions only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'private notification domain commands only' },
        delete: { type: 'conditional', details: 'notification retention or control commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Private notification storage guarded by native transactions and closed domain commands',
    },
    clinicNotificationReadReceipts: {
      slug: 'clinicNotificationReadReceipts',
      displayName: 'ClinicNotificationReadReceipts',
      operations: {
        create: { type: 'conditional', details: 'private notification domain transactions only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'private notification domain commands only' },
        delete: { type: 'conditional', details: 'notification retention or control commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Private notification storage guarded by native transactions and closed domain commands',
    },
    clinicNotificationControls: {
      slug: 'clinicNotificationControls',
      displayName: 'ClinicNotificationControls',
      operations: {
        create: { type: 'conditional', details: 'private notification domain transactions only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'private notification domain commands only' },
        delete: { type: 'conditional', details: 'notification retention or control commands only' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes: 'Private notification storage guarded by native transactions and closed domain commands',
    },
    recoveryRequestEvents: {
      slug: 'recoveryRequestEvents',
      displayName: 'RecoveryRequestEvents',
      operations: {
        create: { type: 'conditional', details: 'owned Auth recovery admission only' },
        read: { type: 'conditional', details: 'private Auth admission and retention only' },
        update: { type: 'conditional', details: 'immutable event rows' },
        delete: { type: 'conditional', details: 'short-lived retention only' },
        admin: { type: 'conditional', details: 'hidden from all generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Separate private target/IP HMAC events; no principal, request or action relationship. Opaque owned command required even with overrideAccess.',
    },
    authActions: {
      slug: 'authActions',
      displayName: 'AuthActions',
      operations: {
        create: { type: 'conditional', details: 'owned Auth system commands only' },
        read: { type: 'platform', details: 'content-free diagnostics only' },
        update: { type: 'conditional', details: 'owned Auth lifecycle commands only' },
        delete: { type: 'conditional', details: 'terminal retention after 42 days only' },
        admin: { type: 'platform', details: 'read-only diagnostics' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
        },
      },
      notes:
        'Private Auth lifecycle; hooks require an opaque command capability even with overrideAccess. Platform reads omit principal and destinations.',
    },
    transactionalEmailOutbox: {
      slug: 'transactionalEmailOutbox',
      displayName: 'TransactionalEmailOutbox',
      operations: {
        create: { type: 'conditional', details: 'private mail module capability and transaction only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'private mail module invariants only' },
        delete: { type: 'conditional', details: 'no generic deletion' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Private mail operation data; public APIs deny every operation and hooks require a scoped identity capability',
    },
    transactionalEmailEvents: {
      slug: 'transactionalEmailEvents',
      displayName: 'TransactionalEmailEvents',
      operations: {
        create: { type: 'conditional', details: 'private mail module capability and transaction only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'private mail module invariants only' },
        delete: { type: 'conditional', details: 'no generic deletion' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Private mail operation data; public APIs deny every operation and hooks require a scoped identity capability',
    },
    transactionalEmailSuppressions: {
      slug: 'transactionalEmailSuppressions',
      displayName: 'TransactionalEmailSuppressions',
      operations: {
        create: { type: 'conditional', details: 'private mail module capability and transaction only' },
        read: { type: 'conditional', details: 'not exposed through generic access' },
        update: { type: 'conditional', details: 'private mail module invariants only' },
        delete: { type: 'conditional', details: 'no generic deletion' },
        admin: { type: 'conditional', details: 'hidden from generic admin access' },
      },
      meta: {
        conditional: {
          create: { kind: 'always-false' },
          read: { kind: 'always-false' },
          update: { kind: 'always-false' },
          delete: { kind: 'always-false' },
          admin: { kind: 'always-false' },
        },
      },
      notes:
        'Private permanent recipient suppression; public APIs deny every operation and hooks require a scoped identity capability',
    },
  },
}
