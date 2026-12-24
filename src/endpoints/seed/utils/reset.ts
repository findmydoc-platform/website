import { createLocalReq } from 'payload'
import { deactivateClinicDoctor } from '@/features/clinicPairs/changes'
import { withPreparationStorage } from '@/features/inquiryPreparations/context'
import { revokeResetClinicAssignment } from '@/features/clinicGroups/staffAssignments'
import { clinicAssignmentRelationId } from '@/auth/utilities/clinicStaffAssignment'
import fs from 'node:fs'
import path from 'node:path'
import type { CollectionSlug, Payload, PayloadRequest, Where } from 'payload'
import { resolveSeedRuntimeEnv } from './runtime'
import { resolveSeedRuntimePolicy } from '@/features/runtimePolicy'
import { baselinePlan, demoPlan } from './plan'
import { loadSeedFile, loadSeedGlobals, type SeedKind, type SeedRecord } from './load-json'
import { resetInquiryAttachmentFiles } from './resetInquiryAttachments'

const demoResetOrder: CollectionSlug[] = [
  'reviewAppeals',
  'reviewResponses',
  'reviews',
  'inquiryLegalHolds',
  'inquiryDeletionProofs',
  'inquiryModerationEvents',
  'inquiryModerationCases',
  'inquiryAuditEvents',
  'inquiryReadPositions',
  'inquiryInternalNotes',
  'inquiryMessages',
  'inquiryAttachments',
  'inquiryConversations',
  'patientClinicInquiries',
  'favoriteclinics',
  'doctortreatments',
  'doctorspecialties',
  'clinictreatments',
  'clinicProfileDrafts',
  'clinicApplications',
  'clinicGalleryEntries',
  'clinicGalleryMedia',
  'doctorMedia',
  'doctors',
  'clinics',
  'clinicMedia',
  'posts',
  'userProfileMedia',
]

const baselineResetOrder: CollectionSlug[] = [
  'treatments',
  'categories',
  'tags',
  'accreditation',
  'medical-specialties',
  'cities',
  'countries',
]

const protectedPrincipalCollections = ['platformStaff', 'clinicStaff', 'patients'] as const
type ProtectedPrincipalCollection = (typeof protectedPrincipalCollections)[number]

type ProtectedRelationSpec = {
  collection: ProtectedPrincipalCollection
  field: 'clinic' | 'country' | 'profileImage'
  kinds: readonly SeedKind[]
  relationTo: CollectionSlug
}

const protectedRelationSpecs: ProtectedRelationSpec[] = [
  {
    collection: 'platformStaff',
    field: 'profileImage',
    kinds: ['baseline', 'demo'],
    relationTo: 'userProfileMedia',
  },
  {
    collection: 'clinicStaff',
    field: 'profileImage',
    kinds: ['baseline', 'demo'],
    relationTo: 'userProfileMedia',
  },
  { collection: 'clinicStaff', field: 'clinic', kinds: ['baseline', 'demo'], relationTo: 'clinics' },
  { collection: 'patients', field: 'profileImage', kinds: ['baseline', 'demo'], relationTo: 'userProfileMedia' },
  { collection: 'patients', field: 'country', kinds: ['baseline'], relationTo: 'countries' },
]

const seedResetContext = {
  disableRevalidate: true,
  seedReset: true,
  skipHooks: true,
  skipClinicStaffAuthSync: true,
}

type ResetCollectionsOptions = {
  onPrepared?: (result: ResetCollectionsResult) => Promise<void> | void
  req?: Partial<PayloadRequest>
}

type ResetCollectionsResult = {
  affectedPostSlugs: string[]
}

type SeedInputMap = Map<string, SeedRecord[]>

type PlannedUserUpdate = {
  collection: ProtectedPrincipalCollection
  data: Record<string, null>
  id: number | string
  resetClinicId?: number
}

const allDocumentsWhere: Where = {
  id: {
    exists: true,
  },
}

const buildResetRequest = (payload: Payload, req: Partial<PayloadRequest> | undefined): Partial<PayloadRequest> => ({
  ...(req ?? {}),
  payload,
  context: {
    ...((req?.context as Record<string, unknown> | undefined) ?? {}),
    ...seedResetContext,
  },
})

const collectPostSlugsBeforeReset = async (payload: Payload): Promise<string[]> => {
  const posts = await payload.find({
    collection: 'posts',
    depth: 0,
    overrideAccess: true,
    pagination: false,
    select: {
      slug: true,
    },
    trash: true,
  })

  return [
    ...new Set(
      posts.docs
        .map((post) => post.slug)
        .filter((slug): slug is string => typeof slug === 'string' && slug.trim().length > 0)
        .map((slug) => slug.trim()),
    ),
  ].sort()
}

const assertProtectedRelationIsNullable = (payload: Payload, spec: ProtectedRelationSpec): void => {
  const collection = payload.config.collections.find((candidate) => candidate.slug === spec.collection)
  if (!collection) {
    throw new Error(`Seed reset preflight failed: collection ${spec.collection} is not configured`)
  }

  const field = collection.fields.find((candidate) => {
    return 'name' in candidate && candidate.name === spec.field
  }) as undefined | { relationTo?: unknown; required?: unknown; type?: unknown }

  if (!field || (field.type !== 'relationship' && field.type !== 'upload')) {
    throw new Error(`Seed reset preflight failed: ${spec.collection}.${spec.field} is not a relation`)
  }

  const relationTargets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo]
  if (!relationTargets.includes(spec.relationTo)) {
    throw new Error(
      `Seed reset preflight failed: ${spec.collection}.${spec.field} does not reference ${spec.relationTo}`,
    )
  }

  if (field.required === true) {
    throw new Error(`Seed reset preflight failed: ${spec.collection}.${spec.field} cannot be cleared safely`)
  }
}

const preflightSeedInputs = async (kind: SeedKind): Promise<SeedInputMap> => {
  const plan = kind === 'baseline' ? baselinePlan : demoPlan
  const inputs: SeedInputMap = new Map()

  if (kind === 'baseline') {
    await loadSeedGlobals()
  }

  for (const step of plan) {
    if (step.kind !== 'collection' || inputs.has(step.fileName)) continue

    const records = await loadSeedFile(kind, step.fileName)
    for (const record of records) {
      if (typeof record.filePath !== 'string' || record.filePath.trim().length === 0) continue

      const assetPath = path.isAbsolute(record.filePath)
        ? record.filePath
        : path.resolve(process.cwd(), record.filePath)

      if (!fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) {
        throw new Error(`Seed reset preflight failed: asset not found for ${kind}/${step.fileName}:${record.stableId}`)
      }
    }

    inputs.set(step.fileName, records)
  }

  return inputs
}

const planProtectedUserRelationCleanup = async (payload: Payload, kind: SeedKind): Promise<PlannedUserUpdate[]> => {
  const updates = new Map<string, PlannedUserUpdate>()

  for (const spec of protectedRelationSpecs) {
    if (!spec.kinds.includes(kind)) continue

    assertProtectedRelationIsNullable(payload, spec)

    const result = await payload.find({
      collection: spec.collection,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      where: {
        [spec.field]: {
          exists: true,
        },
      },
    })

    for (const doc of result.docs) {
      if (typeof doc.id !== 'string' && typeof doc.id !== 'number') {
        throw new Error(`Seed reset preflight failed: ${spec.collection}.${spec.field} has an invalid document id`)
      }

      const key = `${spec.collection}:${String(doc.id)}`
      const current = updates.get(key) ?? {
        collection: spec.collection,
        data: {},
        id: doc.id,
      }
      if (spec.collection === 'clinicStaff' && spec.field === 'clinic') {
        const clinicId = clinicAssignmentRelationId('clinic' in doc ? doc.clinic : null)
        if (!clinicId) throw new Error('Seed reset preflight failed: invalid staff clinic reference')
        current.resetClinicId = clinicId
      }
      current.data[spec.field] = null
      updates.set(key, current)
    }
  }

  return [...updates.values()]
}

const clearProtectedUserRelations = async (
  payload: Payload,
  updates: PlannedUserUpdate[],
  req: Partial<PayloadRequest>,
): Promise<void> => {
  for (const update of updates) {
    payload.logger.info(`Clearing resettable relations on preserved ${update.collection}:${String(update.id)}`)
    const data = { ...update.data }
    if (update.collection === 'clinicStaff' && Object.hasOwn(data, 'clinic')) {
      if (!update.resetClinicId) throw new Error('Seed reset preflight failed: missing expected clinic reference')
      const resetReq = await createLocalReq({ user: req.user ?? undefined, context: req.context }, payload)
      await revokeResetClinicAssignment(resetReq, Number(update.id), update.resetClinicId)
      delete data.clinic
    }
    if (!Object.keys(data).length) continue
    await payload.update({
      collection: update.collection,
      id: update.id,
      data,
      depth: 0,
      overrideAccess: true,
      context: req.context,
      req,
    })
  }
}

const collectResettablePlatformContentMediaStableIds = async (): Promise<string[]> => {
  const baselineMedia = await loadSeedFile('baseline', 'platformContentMedia')
  const demoMedia = await loadSeedFile('demo', 'platformContentMedia')
  const baselineIds = new Set(baselineMedia.map((record) => record.stableId))
  return demoMedia
    .map((record) => record.stableId)
    .filter((id) => !baselineIds.has(id))
    .sort()
}

async function activeClinicOffers(payload: Payload) {
  const { docs } = await payload.find({
    collection: 'clinictreatments',
    where: { active: { equals: true } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: { active: true },
  })
  return docs
}

async function checkPendingSelections(payload: Payload, kind: SeedKind) {
  const req = await createLocalReq({}, payload)
  const selections: Where[] = [{ doctor: { exists: true } }]
  if (kind === 'baseline') selections.push({ treatment: { exists: true } })
  const { docs } = await withPreparationStorage(req, () =>
    payload.find({
      collection: 'inquiryPreparations',
      req,
      overrideAccess: true,
      depth: 0,
      limit: 1,
      select: { expiresAt: true },
      where: {
        and: [
          { submittedInquiry: { exists: false } },
          { expiresAt: { greater_than: new Date().toISOString() } },
          { or: selections },
        ],
      },
    }),
  )
  if (docs.length) throw new Error('Seed reset preflight failed: a pending inquiry protects a selected record.')
}

async function preparePairRetirement(payload: Payload, caller?: Partial<PayloadRequest>) {
  const clinics = await payload.find({
    collection: 'clinics',
    where: { status: { equals: 'approved' } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: { status: true },
  })
  const activeDoctors = await payload.find({
    collection: 'doctors',
    where: { active: { equals: true } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    select: { clinic: true },
  })
  const doctors = activeDoctors.docs.map(({ id, clinic }) => {
    const clinicId = clinicAssignmentRelationId(clinic)
    if (!clinicId) throw new Error('Seed reset preflight failed: missing clinic for active doctor')
    return { doctorId: id, clinicId }
  })
  const offers = doctors.length ? undefined : await activeClinicOffers(payload)
  if (!clinics.docs.length && !doctors.length && !offers?.length) return

  let user = caller?.user
  if (!caller) {
    const { docs } = await payload.find({
      collection: 'platformStaff',
      where: { stableId: { equals: 'seed-platform-admin' } },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    })
    if (docs[0]) user = { ...docs[0], collection: 'platformStaff' }
  }
  if (user?.collection !== 'platformStaff') throw new Error('Seed reset requires a platform operator for clinic pairs.')
  return { user, clinics: clinics.docs, doctors, offers }
}

async function retireClinicPairs(payload: Payload, plan: Awaited<ReturnType<typeof preparePairRetirement>>) {
  if (!plan) return
  const options = { user: plan.user, depth: 0, context: { disableRevalidate: true }, overrideAccess: false } as const
  for (const { id } of plan.clinics) {
    await payload.update({ collection: 'clinics', id, data: { status: 'pending' }, ...options })
  }
  for (const doctor of plan.doctors) {
    await deactivateClinicDoctor({ payload, user: plan.user, ...doctor, disableRevalidate: true })
  }
  const remainingOffers = plan.offers ?? (await activeClinicOffers(payload))
  for (const { id } of remainingOffers) {
    await payload.update({ collection: 'clinictreatments', id, data: { active: false }, ...options })
  }
}

const clearDoctorProfileImages = async (payload: Payload, req: Partial<PayloadRequest>): Promise<void> => {
  const doctors = await payload.find({
    collection: 'doctors',
    where: { profileImage: { exists: true } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    trash: true,
    req,
  })
  for (const doctor of doctors.docs) {
    await payload.update({
      collection: 'doctors',
      id: doctor.id,
      data: { profileImage: null },
      depth: 0,
      overrideAccess: true,
      trash: true,
      context: req.context,
      req: { ...req, transactionID: undefined },
    })
  }
}

const buildResetWhere = (collection: CollectionSlug, platformContentMediaStableIds: string[]): Where => {
  if (collection !== 'platformContentMedia') {
    return allDocumentsWhere
  }

  return {
    stableId: {
      in: platformContentMediaStableIds,
    },
  }
}

const deleteCollection = async (
  payload: Payload,
  collection: CollectionSlug,
  where: Where,
  req: Partial<PayloadRequest>,
): Promise<void> => {
  if (
    [
      'clinicMedia',
      'doctorMedia',
      'doctors',
      'doctorspecialties',
      'doctortreatments',
      'clinicProfileDrafts',
      'clinictreatments',
      'treatments',
    ].includes(collection)
  ) {
    const media = await payload.find({
      collection,
      where,
      depth: 0,
      pagination: false,
      overrideAccess: true,
      trash: true,
      req,
    })
    for (const { id } of media.docs) {
      await payload.delete({
        collection,
        id,
        depth: 0,
        overrideAccess: true,
        trash: true,
        context: req.context,
        req: { ...req, transactionID: undefined },
      })
    }
    return
  }
  const result = await payload
    .delete({
      collection,
      where,
      disableTransaction: true,
      depth: 0,
      overrideAccess: true,
      trash: true,
      context: req.context,
      req,
    })
    .catch(() => {
      throw new Error(`Seed reset failed while deleting ${collection}`)
    })

  if (result.errors.length > 0) {
    const ids = result.errors.map((error) => String(error.id)).join(', ')
    throw new Error(`Seed reset failed while deleting ${collection}: document IDs ${ids}`)
  }
}

export async function resetCollections(
  payload: Payload,
  kind: SeedKind,
  options: ResetCollectionsOptions = {},
): Promise<ResetCollectionsResult> {
  if (await options.req?.transactionID) throw new Error('Seed reset requires independent native deletion owners.')
  const runtimeEnv = resolveSeedRuntimeEnv(undefined, process.env)
  const policy = resolveSeedRuntimePolicy(runtimeEnv)

  if (kind === 'demo' && !policy.allowDemo) {
    throw new Error('Demo reset is disabled in production runtime')
  }

  if (kind === 'baseline' && !policy.allowBaseline) {
    throw new Error('Baseline reset is disabled in this runtime')
  }

  if (!policy.allowReset) {
    throw new Error('Seed reset is disabled in this runtime')
  }

  const resetOrder: CollectionSlug[] = [
    ...demoResetOrder,
    ...(kind === 'baseline' ? baselineResetOrder : []),
    'platformContentMedia',
  ]
  const protectedCollectionsInReset = resetOrder.filter((collection) =>
    protectedPrincipalCollections.includes(collection as ProtectedPrincipalCollection),
  )
  if (protectedCollectionsInReset.length > 0) {
    throw new Error(`Seed reset preflight failed: protected principal collection scheduled for deletion`)
  }

  await preflightSeedInputs(kind)
  await checkPendingSelections(payload, kind)
  const platformContentMediaStableIds = await collectResettablePlatformContentMediaStableIds()
  const plannedUserUpdates = await planProtectedUserRelationCleanup(payload, kind)
  const affectedPostSlugs = await collectPostSlugsBeforeReset(payload)
  const retirement = await preparePairRetirement(payload, options.req)
  const req = buildResetRequest(payload, options.req ?? { user: retirement?.user })
  const result = { affectedPostSlugs }

  await options.onPrepared?.(result)

  await resetInquiryAttachmentFiles(payload, req)
  await clearProtectedUserRelations(payload, plannedUserUpdates, req)
  for (const collection of resetOrder) {
    if (collection === 'doctortreatments') {
      await retireClinicPairs(payload, retirement)
      await clearDoctorProfileImages(payload, req)
    }
    if (collection === 'platformContentMedia' && platformContentMediaStableIds.length === 0) continue
    payload.logger.info(`Resetting ${collection} (${kind})`)
    await deleteCollection(payload, collection, buildResetWhere(collection, platformContentMediaStableIds), req)
  }

  return result
}
