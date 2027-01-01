import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, PayloadRequest } from 'payload'
import { after } from 'next/server.js'
import { hasSameReviewPublicCacheProjection, isReviewPubliclyVisible } from '@/collections/reviews/publicProjection'
import { toLoggedError } from '@/utilities/logging/shared'

import {
  executeRevalidationPlan,
  planRevalidation,
  type ClinicSurfacePublicStatus,
  type ClinicSurfaceRevalidationCollection,
  type RevalidationLogger,
} from '@/utilities/cacheRevalidation'

type RelationId = string | number

type RevalidatableDoc = {
  readonly updatedAt?: string
  readonly id?: RelationId
  readonly slug?: string | null
  readonly status?: string | null
  readonly clinic?: unknown
  readonly doctor?: unknown
  readonly publishedResponse?: unknown
  readonly profileGallery?: unknown
  readonly thumbnail?: unknown
}

type ReviewRevalidatableDoc = RevalidatableDoc & Parameters<typeof isReviewPubliclyVisible>[0]

type ClinicIdentity = {
  readonly id: RelationId
  readonly slug: string
}

type ClinicDependency = ClinicIdentity | 'not-public' | null

const isClinicIdentity = (value: ClinicDependency): value is ClinicIdentity => value !== null && value !== 'not-public'

const isRevalidationDisabled = (req: PayloadRequest): boolean =>
  Boolean(req.context.disableRevalidate || req.context.skipHooks)

const normalizeId = (value: unknown, label: string): RelationId => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) return value

  throw new Error(`Missing required ${label}`)
}

const normalizeOptionalId = (value: unknown): RelationId | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) return value

  return null
}

const normalizeSlug = (value: unknown, label: string): string => {
  if (typeof value === 'string' && value.trim()) return value

  throw new Error(`Missing required ${label}`)
}

const normalizeOptionalStatus = (value: unknown): ClinicSurfacePublicStatus | undefined =>
  typeof value === 'string' && value.trim() ? (value as ClinicSurfacePublicStatus) : undefined

const extractRelationId = (value: unknown): RelationId | null => {
  const directId = normalizeOptionalId(value)
  if (directId !== null) return directId

  if (value && typeof value === 'object' && 'id' in value) {
    return normalizeOptionalId((value as { id?: unknown }).id)
  }

  return null
}

const extractClinicIdentityFromRelation = (value: unknown): ClinicIdentity | null => {
  if (!value || typeof value !== 'object') return null

  const record = value as { id?: unknown; slug?: unknown; status?: unknown; deletedAt?: unknown }
  const id = normalizeOptionalId(record.id)
  const slug = typeof record.slug === 'string' ? record.slug.trim() : ''

  if (id === null || !slug || record.status !== 'approved' || record.deletedAt) {
    return null
  }

  return { id, slug }
}

const resolveClinicDependency = async (req: PayloadRequest, value: unknown): Promise<ClinicDependency> => {
  const embedded = extractClinicIdentityFromRelation(value)
  if (embedded) return embedded

  const id = extractRelationId(value)
  if (id === null) return null

  try {
    const clinic = (await req.payload.findByID({
      collection: 'clinics',
      id,
      depth: 0,
      overrideAccess: true,
      req,
      select: {
        id: true,
        slug: true,
        status: true,
        deletedAt: true,
      },
    })) as { id?: unknown; slug?: unknown; status?: unknown; deletedAt?: unknown } | null

    if (
      clinic?.deletedAt ||
      clinic?.status === 'pending' ||
      clinic?.status === 'draft' ||
      clinic?.status === 'rejected'
    )
      return 'not-public'
    return extractClinicIdentityFromRelation(clinic)
  } catch {
    return null
  }
}

const resolveClinicIdentity = async (req: PayloadRequest, value: unknown): Promise<ClinicIdentity | null> => {
  const identity = await resolveClinicDependency(req, value)
  return isClinicIdentity(identity) ? identity : null
}

const findDoctorForRevalidation = async (req: PayloadRequest, value: unknown) => {
  const doctorId = extractRelationId(value)
  if (doctorId === null) return null

  try {
    return await req.payload.findByID({
      collection: 'doctors',
      id: doctorId,
      depth: 0,
      overrideAccess: true,
      req,
      select: { clinic: true, active: true },
    })
  } catch {
    return null
  }
}

const resolveDoctorClinicIdentity = async (req: PayloadRequest, value: unknown): Promise<ClinicIdentity | null> => {
  if (value && typeof value === 'object' && 'clinic' in value) {
    const identity = await resolveClinicIdentity(req, value.clinic)
    if (identity) return identity
  }

  const doctor = await findDoctorForRevalidation(req, value)
  return resolveClinicIdentity(req, doctor?.clinic)
}

const uniqueIdentities = (identities: readonly ClinicIdentity[]): ClinicIdentity[] => {
  const byId = new Map<string, ClinicIdentity>()

  for (const identity of identities) {
    byId.set(String(identity.id), identity)
  }

  return [...byId.values()]
}

const executePlan = (event: Parameters<typeof planRevalidation>[0], logger: RevalidationLogger): void => {
  const plan = planRevalidation(event)
  executeRevalidationPlan(plan, { logger })
}

const resolveClinicOperation = ({
  previousSlug,
  previousStatus,
  slug,
  status,
}: {
  readonly previousSlug?: string
  readonly previousStatus?: ClinicSurfacePublicStatus
  readonly slug: string
  readonly status: ClinicSurfacePublicStatus
}) => {
  if (status === 'approved' && previousStatus !== 'approved') return 'publish'
  if (status !== 'approved' && previousStatus === 'approved') return 'unpublish'
  if (status === 'approved' && previousStatus === 'approved' && previousSlug && previousSlug !== slug) {
    return 'slug-change'
  }

  return 'update'
}

export const dispatchClinicChangeRevalidation = ({
  doc,
  previousDoc,
  req,
}: {
  readonly doc: RevalidatableDoc
  readonly previousDoc?: RevalidatableDoc
  readonly req: PayloadRequest
}): void => {
  const current = doc as RevalidatableDoc
  const previous = previousDoc as RevalidatableDoc | undefined
  const id = normalizeId(current.id, 'clinic id')
  const slug = normalizeSlug(current.slug, 'clinic slug')
  const status = normalizeOptionalStatus(current.status)
  const previousStatus = normalizeOptionalStatus(previous?.status)
  const previousSlug = typeof previous?.slug === 'string' && previous.slug.trim() ? previous.slug : undefined

  if (!status) {
    throw new Error('Missing required clinic status')
  }

  executePlan(
    {
      kind: 'clinic-surface',
      collection: 'clinics',
      operation: resolveClinicOperation({ slug, status, previousSlug, previousStatus }),
      source: { kind: 'payload-hook', id: `clinics:${id}` },
      subject: {
        id,
        slug,
        ...(previousSlug ? { previousSlug } : {}),
        status,
        ...(previousStatus ? { previousStatus } : {}),
      },
    },
    req.payload.logger,
  )
}

export const dispatchClinicGalleryChangeRevalidation = ({
  doc,
  mainImageChanged,
  previousDoc,
  req,
}: {
  readonly doc: RevalidatableDoc
  readonly mainImageChanged: boolean
  readonly previousDoc?: RevalidatableDoc
  readonly req: PayloadRequest
}): void => {
  const current = doc as RevalidatableDoc
  const previous = previousDoc as RevalidatableDoc | undefined
  const id = normalizeId(current.id, 'clinic id')
  const slug = normalizeSlug(current.slug, 'clinic slug')
  const status = normalizeOptionalStatus(current.status)
  const previousStatus = normalizeOptionalStatus(previous?.status)
  const previousSlug = typeof previous?.slug === 'string' && previous.slug.trim() ? previous.slug : undefined

  if (!status) throw new Error('Missing required clinic status')

  executePlan(
    {
      kind: 'clinic-surface',
      collection: 'clinics',
      operation: 'update',
      source: { kind: 'payload-hook', id: `clinics:${id}:gallery` },
      subject: {
        id,
        slug,
        ...(previousSlug ? { previousSlug } : {}),
        status,
        ...(previousStatus ? { previousStatus } : {}),
        globalDetailImpact: false,
        listingImpact: mainImageChanged,
      },
    },
    req.payload.logger,
  )
}

const dispatchClinicMediaChangeAfterCommit = async (
  req: PayloadRequest,
  clinicId: RelationId,
  mediaId: RelationId,
): Promise<void> => {
  const clinic = (await req.payload.findByID({
    collection: 'clinics',
    depth: 0,
    id: clinicId,
    overrideAccess: true,
    req,
  })) as RevalidatableDoc
  const galleryIds = Array.isArray(clinic.profileGallery) ? clinic.profileGallery.map(extractRelationId) : []
  const mainImageChanged = String(extractRelationId(clinic.thumbnail) ?? '') === String(mediaId)
  if (!mainImageChanged && !galleryIds.some((id) => id !== null && String(id) === String(mediaId))) return

  dispatchClinicGalleryChangeRevalidation({
    doc: clinic,
    mainImageChanged,
    previousDoc: clinic,
    req,
  })
}

export const revalidateClinicMediaChange: CollectionAfterChangeHook = ({ doc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  const current = doc as RevalidatableDoc
  const mediaId = normalizeId(current.id, 'clinic media id')
  const clinicId = extractRelationId(current.clinic)
  if (clinicId === null) return doc

  return req.payload
    .findByID({
      collection: 'clinics',
      depth: 0,
      id: clinicId,
      overrideAccess: true,
      req,
      select: { profileGallery: true, thumbnail: true },
    })
    .then((clinic) => {
      const galleryIds = Array.isArray(clinic.profileGallery) ? clinic.profileGallery.map(extractRelationId) : []
      const isThumbnail = String(extractRelationId(clinic.thumbnail) ?? '') === String(mediaId)
      if (!isThumbnail && !galleryIds.some((id) => id !== null && String(id) === String(mediaId))) return doc

      try {
        after(async () => {
          try {
            await dispatchClinicMediaChangeAfterCommit(req, clinicId, mediaId)
          } catch (error: unknown) {
            req.payload.logger.error(
              {
                clinicId: String(clinicId),
                err: toLoggedError(error),
                event: 'clinic_gallery.media_revalidation_failed',
                mediaId: String(mediaId),
              },
              'Clinic gallery media revalidation failed',
            )
          }
        })
      } catch (error: unknown) {
        req.payload.logger.error(
          {
            clinicId: String(clinicId),
            err: toLoggedError(error),
            event: 'clinic_gallery.media_revalidation_schedule_failed',
            mediaId: String(mediaId),
          },
          'Clinic gallery media revalidation could not be scheduled',
        )
      }

      return doc
    })
}

export const revalidateClinicChange: CollectionAfterChangeHook = ({ doc, previousDoc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  dispatchClinicChangeRevalidation({ doc, previousDoc, req })

  return doc
}

export const revalidateClinicDelete: CollectionAfterDeleteHook = ({ doc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  const current = doc as RevalidatableDoc
  const id = normalizeId(current.id, 'clinic id')
  const slug = normalizeSlug(current.slug, 'clinic slug')
  const status = normalizeOptionalStatus(current.status)

  if (!status) {
    throw new Error('Missing required clinic status')
  }

  executePlan(
    {
      kind: 'clinic-surface',
      collection: 'clinics',
      operation: 'delete',
      source: { kind: 'payload-hook', id: `clinics:${id}` },
      subject: {
        id,
        slug,
        status,
        previousStatus: status,
      },
    },
    req.payload.logger,
  )

  return doc
}

type RelatedClinicSurfaceRevalidationArgs = {
  readonly collection: ClinicSurfaceRevalidationCollection
  readonly currentClinics: readonly ClinicIdentity[]
  readonly doc: RevalidatableDoc
  readonly globalDetailImpact?: boolean
  readonly operation: 'delete' | 'related-update'
  readonly previousClinics?: readonly ClinicIdentity[]
  readonly req: PayloadRequest
  readonly status?: ClinicSurfacePublicStatus
  readonly previousStatus?: ClinicSurfacePublicStatus
}

const dispatchRelatedClinicSurfaceRevalidation = ({
  collection,
  currentClinics,
  doc,
  globalDetailImpact,
  operation,
  previousClinics = [],
  req,
  status,
  previousStatus,
}: RelatedClinicSurfaceRevalidationArgs): void => {
  const id = normalizeId(doc.id, `${collection} id`)
  const current = uniqueIdentities(currentClinics)
  const previous = uniqueIdentities(previousClinics)

  const dispatch = () =>
    executePlan(
      {
        kind: 'clinic-surface',
        collection,
        operation,
        source: { kind: 'payload-hook', id: `${collection}:${id}` },
        subject: {
          id,
          ...(status ? { status } : {}),
          ...(previousStatus ? { previousStatus } : {}),
          ...(globalDetailImpact === undefined ? {} : { globalDetailImpact }),
          ...(current.length > 0 ? { clinicIds: current.map((clinic) => clinic.id) } : {}),
          ...(current.length > 0 ? { clinicSlugs: current.map((clinic) => clinic.slug) } : {}),
          ...(previous.length > 0 ? { previousClinicIds: previous.map((clinic) => clinic.id) } : {}),
          ...(previous.length > 0 ? { previousClinicSlugs: previous.map((clinic) => clinic.slug) } : {}),
        },
      },
      req.payload.logger,
    )

  if (
    req.transactionID &&
    (collection === 'doctors' || collection === 'doctortreatments' || collection === 'clinictreatments')
  ) {
    try {
      after(async () => {
        try {
          const saved = await req.payload.findByID({
            collection,
            id,
            depth: 0,
            overrideAccess: true,
            disableErrors: true,
            trash: true,
            select: { updatedAt: true },
          })
          if (
            operation === 'delete'
              ? saved
              : !saved || (doc.updatedAt && Date.parse(saved.updatedAt) < Date.parse(doc.updatedAt))
          )
            return
        } catch (error: unknown) {
          req.payload.logger.error(
            { collection, id, err: toLoggedError(error) },
            'Could not verify the committed revision. Refreshing affected clinic pages.',
          )
        }
        dispatch()
      })
      return
    } catch {
      return dispatch()
    }
  }
  dispatch()
}

export function dispatchClinicPairChangeRevalidation(
  req: PayloadRequest,
  clinic: ClinicIdentity,
  targets: readonly { collection: 'doctors' | 'clinictreatments' | 'doctortreatments'; id: number }[],
) {
  if (isRevalidationDisabled(req)) return
  for (const { collection, id } of targets)
    dispatchRelatedClinicSurfaceRevalidation({
      collection,
      doc: { id },
      currentClinics: [clinic],
      operation: collection === 'doctortreatments' ? 'delete' : 'related-update',
      req,
      globalDetailImpact: collection === 'doctortreatments' ? false : undefined,
    })
}

const revalidateRelatedClinicSurface = async (
  args: RelatedClinicSurfaceRevalidationArgs,
): Promise<RevalidatableDoc> => {
  if (isRevalidationDisabled(args.req)) return args.doc

  dispatchRelatedClinicSurfaceRevalidation(args)

  return args.doc
}

export const revalidateClinicTreatmentChange: CollectionAfterChangeHook = async ({ doc, previousDoc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  await dispatchClinicTreatmentChangeRevalidation({ doc, previousDoc, req })

  return doc
}

export const dispatchClinicTreatmentChangeRevalidation = async ({
  doc,
  previousDoc,
  req,
}: {
  doc: unknown
  previousDoc?: unknown
  req: PayloadRequest
}): Promise<void> => {
  const current = doc as RevalidatableDoc
  const previous = previousDoc as RevalidatableDoc | undefined

  dispatchRelatedClinicSurfaceRevalidation({
    collection: 'clinictreatments',
    currentClinics: [await resolveClinicIdentity(req, current.clinic)].filter(isClinicIdentity),
    previousClinics: [await resolveClinicIdentity(req, previous?.clinic)].filter(isClinicIdentity),
    doc: current,
    operation: 'related-update',
    req,
  })
}

export const revalidateClinicTreatmentDelete: CollectionAfterDeleteHook = async ({ doc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  return revalidateRelatedClinicSurface({
    collection: 'clinictreatments',
    currentClinics: [await resolveClinicIdentity(req, (doc as RevalidatableDoc).clinic)].filter(isClinicIdentity),
    doc: doc as RevalidatableDoc,
    operation: 'delete',
    req,
  })
}

export const revalidateDoctorChange: CollectionAfterChangeHook = async ({ doc, previousDoc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  const current = doc as RevalidatableDoc
  const previous = previousDoc as RevalidatableDoc | undefined

  return revalidateRelatedClinicSurface({
    collection: 'doctors',
    currentClinics: [await resolveClinicIdentity(req, current.clinic)].filter(isClinicIdentity),
    previousClinics: [await resolveClinicIdentity(req, previous?.clinic)].filter(isClinicIdentity),
    doc: current,
    operation: 'related-update',
    req,
  })
}

export const revalidateDoctorMediaChange: CollectionAfterChangeHook = async ({ doc, operation, req }) => {
  if (operation !== 'update' || isRevalidationDisabled(req)) return doc

  const media = doc as RevalidatableDoc
  const doctorId = extractRelationId(media.doctor)
  if (doctorId === null) return doc

  const {
    docs: [doctor],
  } = await req.payload.find({
    collection: 'doctors',
    where: { id: { equals: doctorId } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
    select: { clinic: true, active: true, profileImage: true },
  })
  if (!doctor?.active || String(extractRelationId(doctor.profileImage)) !== String(media.id)) return doc

  await revalidateRelatedClinicSurface({
    collection: 'doctors',
    currentClinics: [await resolveClinicIdentity(req, doctor.clinic)].filter(isClinicIdentity),
    doc: doctor,
    operation: 'related-update',
    req,
  })
  return doc
}

export const revalidateDoctorDelete: CollectionAfterDeleteHook = async ({ doc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  return revalidateRelatedClinicSurface({
    collection: 'doctors',
    currentClinics: [await resolveClinicIdentity(req, (doc as RevalidatableDoc).clinic)].filter(isClinicIdentity),
    doc: doc as RevalidatableDoc,
    operation: 'delete',
    req,
  })
}

type DoctorJoinCollection = 'doctorspecialties' | 'doctortreatments'

export async function dispatchDoctorJoinChangeRevalidation({
  collection,
  doc,
  operation,
  previousDoc,
  req,
}: {
  collection: DoctorJoinCollection
  doc: RevalidatableDoc
  operation: 'create' | 'update'
  previousDoc?: RevalidatableDoc
  req: PayloadRequest
}) {
  if (isRevalidationDisabled(req)) return
  const currentClinic = await resolveDoctorClinicIdentity(req, doc.doctor)
  const previousClinic = await resolveDoctorClinicIdentity(req, previousDoc?.doctor)

  dispatchRelatedClinicSurfaceRevalidation({
    collection,
    currentClinics: [currentClinic].filter(isClinicIdentity),
    previousClinics: [previousClinic].filter(isClinicIdentity),
    globalDetailImpact:
      collection === 'doctortreatments' ? !currentClinic || (operation === 'update' && !previousClinic) : undefined,
    doc,
    operation: 'related-update',
    req,
  })
}

const revalidateDoctorJoinChange =
  (collection: DoctorJoinCollection): CollectionAfterChangeHook =>
  async ({ doc, operation, previousDoc, req }) => {
    await dispatchDoctorJoinChangeRevalidation({ collection, doc, operation, previousDoc, req })
    return doc
  }

const revalidateDoctorJoinDelete =
  (collection: DoctorJoinCollection): CollectionAfterDeleteHook =>
  async ({ doc, req }) => {
    if (isRevalidationDisabled(req)) return doc

    const clinic = await resolveDoctorClinicIdentity(req, (doc as RevalidatableDoc).doctor)
    return revalidateRelatedClinicSurface({
      collection,
      currentClinics: [clinic].filter(isClinicIdentity),
      globalDetailImpact: collection === 'doctortreatments' ? !clinic : undefined,
      doc: doc as RevalidatableDoc,
      operation: 'delete',
      req,
    })
  }

export const revalidateDoctorSpecialtyChange = revalidateDoctorJoinChange('doctorspecialties')
export const revalidateDoctorSpecialtyDelete = revalidateDoctorJoinDelete('doctorspecialties')
export const revalidateDoctorTreatmentChange = revalidateDoctorJoinChange('doctortreatments')
export const revalidateDoctorTreatmentDelete = revalidateDoctorJoinDelete('doctortreatments')

const reviewProjectionFields = [
  'withdrawalState',
  'publicMeasure',
  'deletedAt',
  'clinic',
  'doctor',
  'treatment',
  'starRating',
  'reviewDate',
  'publicAuthorName',
] as const

const isIncompleteReview = (review: ReviewRevalidatableDoc | undefined): boolean => {
  if (!review?.status) return true
  if (!isReviewPubliclyVisible(review)) return false
  if (reviewProjectionFields.some((field) => review[field] === undefined)) return true
  if (review.publicMeasure === 'placeholder') return false
  if (review.publicMeasure === 'redaction') return review.publicComment === undefined
  return review.comment === undefined || (review.publicMeasure === 'context' && review.publicNotice === undefined)
}

const reviewClinicLookups = (req: PayloadRequest) => {
  const identities = new Map<string, ClinicDependency>()
  const clinicIdentity = async (value: unknown) => {
    const id = extractRelationId(value)
    if (id === null) return null
    const key = String(id)
    const embedded = extractClinicIdentityFromRelation(value)
    if (embedded) identities.set(key, embedded)
    else if (!identities.has(key)) identities.set(key, await resolveClinicDependency(req, id))
    return identities.get(key) ?? null
  }

  const ratingClinic = async (value: unknown): Promise<ClinicDependency> => {
    const doctor =
      value && typeof value === 'object' && 'clinic' in value ? value : await findDoctorForRevalidation(req, value)
    if (doctor && 'active' in doctor && doctor.active === false) return 'not-public'
    return clinicIdentity(doctor?.clinic)
  }

  return { clinicIdentity, ratingClinic }
}

const dispatchReviewRevalidation = async ({
  doc,
  operation,
  previousDoc,
  req,
}: {
  readonly doc: ReviewRevalidatableDoc
  readonly operation: 'create' | 'update' | 'delete'
  readonly previousDoc?: ReviewRevalidatableDoc
  readonly req: PayloadRequest
}): Promise<void> => {
  const incomplete = isIncompleteReview(doc) || (operation === 'update' && isIncompleteReview(previousDoc))
  const current = operation !== 'delete' && isReviewPubliclyVisible(doc) ? doc : undefined
  const previous = previousDoc && isReviewPubliclyVisible(previousDoc) ? previousDoc : undefined
  if (!incomplete && hasSameReviewPublicCacheProjection(current, previous)) return

  const { clinicIdentity, ratingClinic } = reviewClinicLookups(req)
  const currentClinics = current ? [await clinicIdentity(current.clinic)] : []
  const previousClinics = previous ? [await clinicIdentity(previous.clinic)] : []
  const doctorChanged = extractRelationId(current?.doctor) !== extractRelationId(previous?.doctor)
  if (doctorChanged || current?.starRating !== previous?.starRating) {
    const doctorClinic = current ? await ratingClinic(current.doctor) : null
    if (current) currentClinics.push(doctorClinic)
    if (previous) previousClinics.push(doctorChanged ? await ratingClinic(previous.doctor) : doctorClinic)
  }

  dispatchRelatedClinicSurfaceRevalidation({
    collection: 'reviews',
    currentClinics: currentClinics.filter(isClinicIdentity),
    previousClinics: previousClinics.filter(isClinicIdentity),
    globalDetailImpact: incomplete || currentClinics.includes(null) || previousClinics.includes(null),
    doc,
    operation: operation === 'delete' ? 'delete' : 'related-update',
    req,
    status: normalizeOptionalStatus(doc.status),
    previousStatus: normalizeOptionalStatus(previousDoc?.status),
  })
}

export const dispatchReviewChangeRevalidation = async (args: {
  readonly doc: ReviewRevalidatableDoc
  readonly previousDoc?: ReviewRevalidatableDoc
  readonly req: PayloadRequest
}): Promise<void> => dispatchReviewRevalidation({ ...args, operation: 'update' })

export const revalidateReviewChange: CollectionAfterChangeHook = async ({ doc, operation, previousDoc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  await dispatchReviewRevalidation({ doc, operation, previousDoc, req })

  return doc
}

export const revalidateReviewDelete: CollectionAfterDeleteHook = async ({ doc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  await dispatchReviewRevalidation({ doc, operation: 'delete', previousDoc: doc, req })

  return doc
}

type PublicReviewResponseProjection = {
  readonly approvedAt: string
  readonly body: string
}

const publicReviewResponseProjection = (value: unknown): PublicReviewResponseProjection | null => {
  if (!value || typeof value !== 'object') return null

  const response = value as { approvedAt?: unknown; body?: unknown; isBlocked?: unknown }
  const body = typeof response.body === 'string' ? response.body.trim() : ''
  const approvedAt = typeof response.approvedAt === 'string' ? response.approvedAt.trim() : ''

  if (!body || !approvedAt || response.isBlocked === true) return null
  return { approvedAt, body }
}

const hasSamePublicReviewResponse = (
  current: PublicReviewResponseProjection | null,
  previous: PublicReviewResponseProjection | null,
): boolean =>
  current?.body === previous?.body &&
  current?.approvedAt === previous?.approvedAt &&
  Boolean(current) === Boolean(previous)

export const revalidateReviewResponseChange: CollectionAfterChangeHook = async ({ doc, previousDoc, req }) => {
  if (isRevalidationDisabled(req)) return doc

  const current = doc as RevalidatableDoc
  const previous = previousDoc as RevalidatableDoc | undefined
  const currentPublic = publicReviewResponseProjection(current.publishedResponse)
  const previousPublic = publicReviewResponseProjection(previous?.publishedResponse)

  if (hasSamePublicReviewResponse(currentPublic, previousPublic)) {
    return doc
  }

  return revalidateRelatedClinicSurface({
    collection: 'reviewResponses',
    currentClinics: [await resolveClinicIdentity(req, current.clinic)].filter(isClinicIdentity),
    previousClinics: [await resolveClinicIdentity(req, previous?.clinic)].filter(isClinicIdentity),
    doc: current,
    operation: 'related-update',
    req,
    status: currentPublic ? 'public' : undefined,
    previousStatus: previousPublic ? 'public' : undefined,
  })
}

const buildBroadCollectionHook =
  (collection: ClinicSurfaceRevalidationCollection): CollectionAfterChangeHook =>
  ({ doc, req }) => {
    if (isRevalidationDisabled(req)) return doc

    const id = normalizeId((doc as RevalidatableDoc).id, `${collection} id`)

    executePlan(
      {
        kind: 'clinic-surface',
        collection,
        operation: 'related-update',
        source: { kind: 'payload-hook', id: `${collection}:${id}` },
        subject: { id },
      },
      req.payload.logger,
    )

    return doc
  }

const buildBroadCollectionDeleteHook =
  (collection: ClinicSurfaceRevalidationCollection): CollectionAfterDeleteHook =>
  ({ doc, req }) => {
    if (isRevalidationDisabled(req)) return doc

    const id = normalizeId((doc as RevalidatableDoc).id, `${collection} id`)

    executePlan(
      {
        kind: 'clinic-surface',
        collection,
        operation: 'delete',
        source: { kind: 'payload-hook', id: `${collection}:${id}` },
        subject: { id },
      },
      req.payload.logger,
    )

    return doc
  }

export const revalidateTreatmentChange = buildBroadCollectionHook('treatments')
export const revalidateTreatmentDelete = buildBroadCollectionDeleteHook('treatments')
export const revalidateMedicalSpecialtyChange = buildBroadCollectionHook('medical-specialties')
export const revalidateMedicalSpecialtyDelete = buildBroadCollectionDeleteHook('medical-specialties')
export const revalidateCityChange = buildBroadCollectionHook('cities')
export const revalidateCityDelete = buildBroadCollectionDeleteHook('cities')
export const revalidateCountryChange = buildBroadCollectionHook('countries')
export const revalidateCountryDelete = buildBroadCollectionDeleteHook('countries')
export const revalidateTagChange = buildBroadCollectionHook('tags')
export const revalidateTagDelete = buildBroadCollectionDeleteHook('tags')
export const revalidateAccreditationChange = buildBroadCollectionHook('accreditation')
export const revalidateAccreditationDelete = buildBroadCollectionDeleteHook('accreditation')
