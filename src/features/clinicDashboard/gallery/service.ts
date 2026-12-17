import { runPlatformClinicWrite } from '@/features/clinicNotifications/platformClinicWrite'
import type { ContentLocale } from '@/utilities/contentLocalization'
import {
  describeGalleryMedia,
  effectiveGalleryText,
  galleryMediaRevision,
  localizedGalleryCaption,
} from './localizedMedia'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { authorizeClinicGalleryTarget } from './authorization'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { currentClinicProfileAccess } from '@/access/clinicCurrentScope'
import { platformOnlyFieldAccess } from '@/access/fieldAccess'
import { isPlatformStaff } from '@/access/isPlatformStaff'

import type { Clinic, ClinicMedia } from '@/payload-types'
import { relationId } from '@/collections/clinics/profileGallery'
import { preserveOrCanonicalizeDescription, richTextToPlainText } from '@/features/clinicDashboard/profile/richText'
import { dispatchClinicGalleryChangeRevalidation } from '@/hooks/revalidateClinicSurfaces'
import { getServerSideURL } from '@/utilities/getURL'
import { resolveMediaDescriptorFromLoadedRelation } from '@/utilities/media/relationMedia'
import { versionPayloadMediaFileUrl } from '@/utilities/media/fileUrls'
import type { RequestFile } from '@/utilities/requestFileUtils'
import {
  clinicGalleryConstraints,
  type ClinicGalleryDiscardInput,
  type ClinicGalleryMediaDTO,
  type ClinicGallerySaveInput,
  type ClinicGallerySnapshotDTO,
  type ClinicGalleryUploadInput,
} from './contracts'

export type ClinicGalleryServiceErrorKind = 'conflict' | 'invalid-input' | 'not-found' | 'unavailable'

export class ClinicGalleryServiceError extends Error {
  constructor(
    readonly kind: ClinicGalleryServiceErrorKind,
    message: string,
  ) {
    super(message)
    this.name = 'ClinicGalleryServiceError'
  }
}

type RelationId = number | string

type GalleryContext = {
  clinic: Clinic
  galleryIds: RelationId[]
}

export type ClinicGalleryReadResult = {
  cleanupCandidateIds: string[]
  snapshot: ClinicGallerySnapshotDTO
}

export type ClinicGallerySaveResult = ClinicGalleryReadResult & {
  removedMediaIds: string[]
}

const CLINIC_GALLERY_ABANDONED_DRAFT_MIN_AGE_MS = 24 * 60 * 60 * 1_000

const payloadId = (value: string): RelationId => {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : value
}

const uniqueRelationIds = (values: unknown): RelationId[] => {
  if (!Array.isArray(values)) return []
  const ids = values.map(relationId).filter((id): id is RelationId => id !== null)
  return [...new Map(ids.map((id) => [String(id), id])).values()]
}

const readGalleryContext = async (
  req: PayloadRequest,
  clinicId: RelationId,
  overrideAccess = true,
): Promise<GalleryContext> => {
  await authorizeClinicGalleryTarget(req, clinicId, Boolean(await req.transactionID))
  const clinic = await req.payload.findByID({
    collection: 'clinics',
    depth: 0,
    id: clinicId,
    overrideAccess,
    req,
  })

  return {
    clinic,
    galleryIds: uniqueRelationIds(clinic.profileGallery),
  }
}

const mediaFileUrl = (media: ClinicMedia, size?: keyof NonNullable<ClinicMedia['sizes']>): string | null => {
  const sized = size ? media.sizes?.[size] : undefined
  const directUrl = sized?.url ?? (!size ? media.url : null)
  const filename = sized?.filename ?? (!size ? media.filename : null)

  if (typeof directUrl === 'string' && directUrl.trim()) {
    return new URL(versionPayloadMediaFileUrl(directUrl, media.updatedAt), getServerSideURL()).toString()
  }
  if (typeof filename === 'string' && filename.trim()) {
    return new URL(
      versionPayloadMediaFileUrl(`/api/clinicMedia/file/${filename}`, media.updatedAt),
      getServerSideURL(),
    ).toString()
  }
  return null
}

const mediaDTO = (media: ClinicMedia): ClinicGalleryMediaDTO => {
  const descriptor = resolveMediaDescriptorFromLoadedRelation(media, 'clinicMedia')
  const sourceUrl = descriptor?.url ?? mediaFileUrl(media)
  if (!sourceUrl) throw new ClinicGalleryServiceError('unavailable', 'A clinic gallery image is unavailable.')
  const clinicId = relationId(media.clinic)
  if (clinicId === null) throw new ClinicGalleryServiceError('unavailable', 'The gallery media owner is unavailable.')
  const imagePath = `/api/clinic-dashboard/clinics/${encodeURIComponent(String(clinicId))}/gallery/media/${encodeURIComponent(String(media.id))}/image`
  const url = new URL(imagePath, getServerSideURL()).toString()

  const captionText = richTextToPlainText(media.caption)
  const thumbnailUrl = mediaFileUrl(media, 'thumbnail') ? `${url}?size=thumbnail` : null

  return {
    alt: typeof media.alt === 'string' ? media.alt : '',
    ...(captionText ? { captionText } : {}),
    ...(typeof media.height === 'number' ? { height: media.height } : {}),
    id: String(media.id),
    status: media.status === 'published' ? 'published' : 'draft',
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    url,
    ...(typeof media.width === 'number' ? { width: media.width } : {}),
  }
}

const readGalleryMedia = async (
  req: PayloadRequest,
  clinicId: RelationId,
  galleryIds: readonly RelationId[],
  overrideAccess = true,
  locale?: ContentLocale,
): Promise<ClinicMedia[]> => {
  if (galleryIds.length === 0) return []

  const result = await req.payload.find({
    collection: 'clinicMedia',
    ...(locale ? { locale, fallbackLocale: false } : {}),
    depth: 0,
    limit: galleryIds.length,
    overrideAccess,
    pagination: false,
    req,
    where: {
      and: [{ id: { in: [...galleryIds] } }, { clinic: { equals: clinicId } }, { status: { equals: 'published' } }],
    },
  })

  const mediaById = new Map(result.docs.map((media) => [String(media.id), media]))
  const ordered = galleryIds
    .map((id) => mediaById.get(String(id)))
    .filter((media): media is ClinicMedia => Boolean(media))
  if (ordered.length !== galleryIds.length) {
    throw new ClinicGalleryServiceError('unavailable', 'The clinic gallery contains unavailable images.')
  }
  return ordered
}

export async function readAuthorizedClinicGallery(req: PayloadRequest, clinicId: number, locale: ContentLocale) {
  const { clinic, galleryIds } = await readGalleryContext(req, clinicId, false)
  const items = await readGalleryMedia(req, clinicId, galleryIds, false, locale)
  return { items, revision: clinic.profileRevision ?? 0 }
}

const readAbandonedDraftIds = async (
  req: PayloadRequest,
  clinicId: RelationId,
  referencedIds: readonly RelationId[],
): Promise<string[]> => {
  const abandonedBefore = new Date(Date.now() - CLINIC_GALLERY_ABANDONED_DRAFT_MIN_AGE_MS).toISOString()
  const drafts = await req.payload.find({
    collection: 'clinicMedia',
    depth: 0,
    limit: clinicGalleryConstraints.maxItems,
    overrideAccess: true,
    pagination: false,
    req,
    sort: 'createdAt',
    where: {
      and: [
        { clinic: { equals: clinicId } },
        { status: { equals: 'draft' } },
        { createdAt: { less_than: abandonedBefore } },
      ],
    },
  })
  const referenced = new Set(referencedIds.map(String))
  return drafts.docs.map((draft) => String(draft.id)).filter((id) => !referenced.has(id))
}

const snapshotFromContext = async (req: PayloadRequest, context: GalleryContext): Promise<ClinicGallerySnapshotDTO> => {
  const media = await readGalleryMedia(req, context.clinic.id, context.galleryIds)
  return {
    constraints: clinicGalleryConstraints,
    items: media.map(mediaDTO),
    revision: context.clinic.profileRevision ?? 0,
  }
}

export const readClinicGallerySnapshot = async (
  req: PayloadRequest,
  clinicId: RelationId,
): Promise<ClinicGalleryReadResult> => {
  const context = await readGalleryContext(req, clinicId)
  const [snapshot, cleanupCandidateIds] = await Promise.all([
    snapshotFromContext(req, context),
    readAbandonedDraftIds(req, clinicId, context.galleryIds),
  ])
  return { cleanupCandidateIds, snapshot }
}

export const uploadClinicGalleryDraft = async (
  req: PayloadRequest,
  clinicId: RelationId,
  input: ClinicGalleryUploadInput,
  file: RequestFile,
): Promise<ClinicGalleryMediaDTO> => {
  await authorizeClinicGalleryTarget(req, clinicId)
  const existingDrafts = await req.payload.count({
    collection: 'clinicMedia',
    overrideAccess: true,
    req,
    where: {
      and: [{ clinic: { equals: clinicId } }, { status: { equals: 'draft' } }],
    },
  })
  if (existingDrafts.totalDocs >= clinicGalleryConstraints.maxItems) {
    throw new ClinicGalleryServiceError('invalid-input', 'Too many unfinished clinic gallery uploads.')
  }

  const media = (await req.payload.create({
    collection: 'clinicMedia',
    context: { clinicGalleryUpload: true },
    data: {
      ...(input.alt ? { alt: input.alt } : {}),
      ...(input.captionText
        ? {
            caption: preserveOrCanonicalizeDescription({
              existing: null,
              nextText: input.captionText,
            }) as ClinicMedia['caption'],
          }
        : {}),
      clinic: Number(clinicId),
      status: 'draft',
    },
    depth: 0,
    draft: false,
    file: file as never,
    overrideAccess: true,
    req,
  } as Parameters<Payload['create']>[0])) as ClinicMedia

  return mediaDTO(media)
}

const duplicateIds = (ids: readonly string[]): boolean => new Set(ids).size !== ids.length

const requireSelectedMedia = async (
  req: PayloadRequest,
  clinicId: RelationId,
  ids: readonly string[],
  overrideAccess: boolean,
  locale?: ContentLocale,
): Promise<ClinicMedia[]> => {
  if (duplicateIds(ids)) {
    throw new ClinicGalleryServiceError('invalid-input', 'Gallery images must be unique.')
  }
  if (ids.length === 0) return []

  const result = await req.payload.find({
    collection: 'clinicMedia',
    ...(locale ? { locale, fallbackLocale: false } : {}),
    depth: 0,
    limit: ids.length,
    overrideAccess,
    pagination: false,
    req,
    where: {
      and: [{ id: { in: ids.map(payloadId) } }, { clinic: { equals: clinicId } }],
    },
  })
  const byId = new Map(result.docs.map((media) => [String(media.id), media]))
  const ordered = ids.map((id) => byId.get(id)).filter((media): media is ClinicMedia => Boolean(media))
  if (ordered.length !== ids.length) {
    throw new ClinicGalleryServiceError('not-found', 'A selected clinic gallery image does not exist.')
  }
  return ordered
}

const isSerializationFailure = (error: unknown): boolean => {
  const visited = new Set<unknown>()
  let current = error
  while (current !== null && typeof current !== 'undefined' && !visited.has(current)) {
    visited.add(current)
    if (typeof current !== 'object' && typeof current !== 'function') return false
    const record = current as Record<string, unknown>
    if (record.code === '40001' || record.sqlState === '40001' || record.sqlstate === '40001') return true
    current = record.cause
  }
  return false
}

const runSerializableTransaction = async <Result>(
  req: PayloadRequest,
  command: () => Promise<Result>,
  retrySerialization = true,
): Promise<Result> => {
  if (typeof req.transactionID !== 'undefined') {
    throw new ClinicGalleryServiceError('unavailable', 'Gallery updates cannot join another transaction.')
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let transactionID: null | number | string = null
    try {
      transactionID = await req.payload.db.beginTransaction({
        accessMode: 'read write',
        isolationLevel: 'serializable',
      })
      if (transactionID === null) {
        throw new ClinicGalleryServiceError('unavailable', 'A gallery transaction could not be started.')
      }
      req.transactionID = transactionID
      const result = await command()
      requireNotificationTransaction(req, transactionID)
      await req.payload.db.commitTransaction(transactionID)
      return result
    } catch (error: unknown) {
      if (transactionID !== null) await req.payload.db.rollbackTransaction(transactionID)
      if (retrySerialization && isSerializationFailure(error)) {
        if (attempt < 3) continue
        throw new ClinicGalleryServiceError('conflict', 'The clinic gallery changed.')
      }
      throw error
    } finally {
      if (transactionID !== null && req.transactionID === transactionID) delete req.transactionID
    }
  }

  throw new ClinicGalleryServiceError('conflict', 'The clinic gallery changed.')
}

type GalleryEdit = {
  expectedRevision: number
  items: ReadonlyArray<{ mediaId: string; alt?: string; captionText?: string }>
}

type GalleryMediaPrecondition = { mediaId: number; revision: string }
type PlatformGalleryEdit = {
  publish: boolean
  locale: ContentLocale
  expectedMediaRevisions: readonly GalleryMediaPrecondition[]
}

function requireMediaRevisions(
  media: readonly ClinicMedia[],
  locale: ContentLocale,
  preconditions: readonly GalleryMediaPrecondition[],
) {
  const expected = new Map(preconditions.map(({ mediaId, revision }) => [mediaId, revision]))
  if (expected.size !== preconditions.length) {
    throw new ClinicGalleryServiceError('invalid-input', 'Supply one revision for each affected gallery image.')
  }
  if (media.some((image) => galleryMediaRevision(image, locale) !== expected.get(image.id))) {
    throw new ClinicGalleryServiceError('conflict', 'A selected gallery image changed or has not been reviewed.')
  }
}

const requireGalleryRevision = (context: GalleryContext, expectedRevision: number) => {
  if ((context.clinic.profileRevision ?? 0) !== expectedRevision) {
    throw new ClinicGalleryServiceError('conflict', 'The clinic gallery changed.')
  }
}

async function commitClinicGallery(
  req: PayloadRequest,
  clinicId: RelationId,
  input: GalleryEdit,
  platform?: PlatformGalleryEdit,
) {
  const command = async () => {
    const context = await readGalleryContext(req, clinicId, !platform)
    if (platform) {
      // The native command owns the computed media status and gallery linkage.
      const access = await currentClinicProfileAccess({ id: context.clinic.id, req })
      if (access !== true || !platformOnlyFieldAccess({ req }) || isPlatformStaff({ req }) !== true) {
        throw new APIError('Gallery access denied.', 403)
      }
    }

    requireGalleryRevision(context, input.expectedRevision)
    if (!platform && input.items.some((item) => !item.alt?.trim())) {
      throw new ClinicGalleryServiceError('invalid-input', 'Gallery images and alt text are invalid.')
    }

    const selectedMedia = await requireSelectedMedia(
      req,
      clinicId,
      input.items.map((item) => item.mediaId),
      !platform,
      platform?.locale,
    )
    const previousIds = new Set(context.galleryIds.map(String))
    if (
      platform &&
      !platform.publish &&
      selectedMedia.some((media) => media.status !== 'published' || !previousIds.has(String(media.id)))
    ) {
      throw new APIError('Publishing a gallery image requires publication access.', 403)
    }

    const changes = selectedMedia.map((media, index) => {
      const item = input.items[index]!
      const previousText = platform
        ? effectiveGalleryText(media, platform.locale)
        : { alt: media.alt ?? '', caption: media.caption, captionText: richTextToPlainText(media.caption) }
      const alt = item.alt?.trim() ?? previousText.alt
      const retainsNativeAlt =
        platform &&
        item.alt === undefined &&
        media.alt?.trim() &&
        media.status === 'published' &&
        previousIds.has(String(media.id))
      if (!alt.trim() && !retainsNativeAlt) {
        throw new ClinicGalleryServiceError('invalid-input', 'Gallery images require alt text.')
      }
      const captionText = platform ? item.captionText?.trim() : (item.captionText?.trim() ?? '')
      return { media, alt, captionText, previousText }
    })
    const selectedIds = selectedMedia.map((media) => media.id)
    const selectedIdSet = new Set(selectedIds.map(String))
    const removedIds = context.galleryIds.filter((id) => !selectedIdSet.has(String(id)))
    if (platform) {
      const removedMedia = await requireSelectedMedia(req, clinicId, removedIds.map(String), false, platform.locale)
      requireMediaRevisions([...selectedMedia, ...removedMedia], platform.locale, platform.expectedMediaRevisions)
    }

    const publishedMedia: ClinicMedia[] = []
    for (const { media, alt, captionText, previousText } of changes) {
      const altChanged = previousText.alt.trim() !== alt.trim()
      const captionChanged = captionText !== undefined && previousText.captionText !== captionText
      if (media.status === 'published' && !altChanged && !captionChanged) {
        publishedMedia.push(media)
        continue
      }

      const editDefaultAlt = platform?.locale === 'en' && !media.localizedAlt?.trim()
      const editDefaultCaption = platform?.locale === 'en' && media.localizedCaption == null
      const text = {
        // Native publication still requires default alt. An existing English override stays localized.
        ...(!platform || !media.alt?.trim() || (altChanged && editDefaultAlt) ? { alt } : {}),
        ...(platform && altChanged && !editDefaultAlt ? { localizedAlt: alt } : {}),
        ...(captionText !== undefined && (!platform || (captionChanged && editDefaultCaption))
          ? {
              caption: preserveOrCanonicalizeDescription({
                existing: media.caption,
                nextText: captionText,
              }) as ClinicMedia['caption'],
            }
          : {}),
        ...(platform && captionChanged && !editDefaultCaption
          ? { localizedCaption: localizedGalleryCaption(previousText.caption, captionText) }
          : {}),
      }
      const updatedMedia = (await req.payload.update({
        collection: 'clinicMedia',
        context: { disableRevalidate: true },
        ...(platform ? { locale: platform.locale, fallbackLocale: false } : {}),
        data: { ...text, status: 'published' },
        depth: 0,
        id: media.id,
        overrideAccess: true,
        req,
      })) as ClinicMedia
      publishedMedia.push(updatedMedia)
    }

    const clinicUpdate = {
      collection: 'clinics' as const,
      context: { disableRevalidate: true },
      data: { profileGallery: selectedIds },
      depth: 0,
      overrideAccess: true,
      req,
    }
    let updatedClinic: Clinic | undefined
    if (platform) {
      updatedClinic = await req.payload.update({ ...clinicUpdate, id: context.clinic.id })
    } else {
      const result = await req.payload.update({
        ...clinicUpdate,
        where: {
          and: [{ id: { equals: context.clinic.id } }, { profileRevision: { equals: input.expectedRevision } }],
        },
      })
      if (result.docs.length === 1) updatedClinic = result.docs[0]
    }
    if (!updatedClinic) throw new ClinicGalleryServiceError('conflict', 'The clinic gallery changed.')

    for (const removedId of removedIds) {
      await req.payload.update({
        collection: 'clinicMedia',
        context: { disableRevalidate: true },
        data: { status: 'draft' },
        depth: 0,
        id: removedId,
        overrideAccess: true,
        req,
      })
    }

    const previousMainId = String(context.galleryIds[0] ?? '')
    const nextMainId = String(selectedIds[0] ?? '')
    const nextMain = changes[0]
    const mainImageChanged =
      previousMainId !== nextMainId || Boolean(nextMain && nextMain.previousText.alt.trim() !== nextMain.alt.trim())

    return {
      mainImageChanged,
      previousClinic: context.clinic,
      publishedMedia,
      removedMediaIds: removedIds.map(String),
      snapshot: {
        constraints: clinicGalleryConstraints,
        items: publishedMedia.map(mediaDTO),
        revision: updatedClinic.profileRevision ?? input.expectedRevision + 1,
      },
      updatedClinic,
    }
  }
  const result = platform
    ? await runPlatformClinicWrite(req, clinicId, command)
    : await runSerializableTransaction(req, command)

  dispatchClinicGalleryChangeRevalidation({
    doc: result.updatedClinic,
    mainImageChanged: result.mainImageChanged,
    previousDoc: result.previousClinic,
    req,
  })

  return {
    cleanupCandidateIds: result.removedMediaIds.slice(0, clinicGalleryConstraints.maxItems),
    removedMediaIds: result.removedMediaIds,
    snapshot: result.snapshot,
    publishedMedia: result.publishedMedia,
  }
}

export const saveClinicGallery = async (
  req: PayloadRequest,
  clinicId: RelationId,
  input: ClinicGallerySaveInput,
): Promise<ClinicGallerySaveResult> => {
  const { publishedMedia: _publishedMedia, ...result } = await commitClinicGallery(req, clinicId, input)
  return result
}

export async function editPlatformClinicGallery(
  req: PayloadRequest,
  clinicId: number,
  input: {
    expectedRevision: number
    expectedMediaRevisions: readonly GalleryMediaPrecondition[]
    locale: ContentLocale
    items: ReadonlyArray<{ mediaId: number; alt?: string; captionText?: string }>
  },
  publish: boolean,
) {
  const { locale, expectedMediaRevisions } = input
  const { snapshot, publishedMedia } = await commitClinicGallery(
    req,
    clinicId,
    { ...input, items: input.items.map((item) => ({ ...item, mediaId: String(item.mediaId) })) },
    { publish, locale, expectedMediaRevisions },
  )
  return {
    clinicId,
    locale,
    revision: snapshot.revision,
    items: publishedMedia.map((media) => describeGalleryMedia(media, locale)),
  }
}

export async function deletePlatformClinicGalleryImage(
  req: PayloadRequest,
  {
    clinicId,
    mediaId,
    locale,
    expectedRevision,
    expectedMediaRevision,
  }: {
    clinicId: number
    mediaId: number
    locale: ContentLocale
    expectedRevision: number
    expectedMediaRevision: string
  },
) {
  return runPlatformClinicWrite(req, clinicId, async () => {
    requireGalleryRevision(await readGalleryContext(req, clinicId, false), expectedRevision)
    const media = await requireSelectedMedia(req, clinicId, [String(mediaId)], false, locale)
    requireMediaRevisions(media, locale, [{ mediaId, revision: expectedMediaRevision }])
    await req.payload.delete({ collection: 'clinicMedia', id: mediaId, overrideAccess: false, req })
    return { clinicId, mediaId, deleted: true }
  })
}

export const discardClinicGalleryDrafts = async (
  req: PayloadRequest,
  clinicId: RelationId,
  input: ClinicGalleryDiscardInput,
): Promise<string[]> => {
  const ids = [...new Set(input.mediaIds)]
  if (ids.length !== input.mediaIds.length) {
    throw new ClinicGalleryServiceError('invalid-input', 'Draft gallery image identifiers must be unique.')
  }

  const [context, media] = await Promise.all([
    readGalleryContext(req, clinicId),
    req.payload.find({
      collection: 'clinicMedia',
      depth: 0,
      limit: ids.length,
      overrideAccess: true,
      pagination: false,
      req,
      where: {
        and: [{ id: { in: ids.map(payloadId) } }, { clinic: { equals: clinicId } }, { status: { equals: 'draft' } }],
      },
    }),
  ])

  const found = new Set(media.docs.map((item) => String(item.id)))
  const referenced = new Set([...context.galleryIds.map(String), String(relationId(context.clinic.thumbnail) ?? '')])
  if (ids.some((id) => !found.has(id) || referenced.has(id))) {
    throw new ClinicGalleryServiceError('not-found', 'A draft clinic gallery image does not exist.')
  }

  return ids
}

/** A protected image URL selects one stored media record; it never supplies authorization. */
export async function readClinicGalleryImageSource(
  req: PayloadRequest,
  clinicId: RelationId,
  mediaId: string,
  size: 'original' | 'thumbnail',
): Promise<string> {
  await authorizeClinicGalleryTarget(req, clinicId)
  const media = (
    await req.payload.find({
      collection: 'clinicMedia',
      depth: 0,
      limit: 1,
      pagination: false,
      overrideAccess: true,
      req,
      where: { and: [{ id: { equals: payloadId(mediaId) } }, { clinic: { equals: clinicId } }] },
    })
  ).docs[0]
  if (!media || String(relationId(media.clinic)) !== String(clinicId))
    throw new ClinicGalleryServiceError('not-found', 'The gallery image does not exist.')
  const raw = mediaFileUrl(media, size === 'thumbnail' ? 'thumbnail' : undefined)
  if (!raw) throw new ClinicGalleryServiceError('not-found', 'The gallery image does not exist.')
  const source = new URL(raw)
  if (source.origin !== new URL(getServerSideURL()).origin || !source.pathname.startsWith('/api/clinicMedia/file/'))
    throw new ClinicGalleryServiceError('unavailable', 'The image source is unavailable.')
  return source.toString()
}
