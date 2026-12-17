import { APIError, type Payload, type PayloadRequest } from 'payload'
import { relationId } from '@/collections/clinics/profileGallery'
import { requireCurrentPlatformStaff, type PlatformStaffLookupOptions } from '@/access/requireCurrentPlatformStaff'
import { clinicGalleryConstraints, clinicGallerySaveInputSchema, getClinicGallerySaveRejection } from './contracts'
import { readAuthorizedClinicGallery, readClinicGallerySnapshot, saveClinicGallery } from './service'
import { preserveOrCanonicalizeDescription, richTextToPlainText } from '@/features/clinicDashboard/profile/richText'
import { readStoredImage } from '@/features/platformMedia/readStoredImage'
import type { ClinicGalleryUploadInput } from './contracts'
import type { ClinicMedia } from '@/payload-types'
import type { RequestFile } from '@/utilities/requestFileUtils'

async function requirePlatformClinicAccess(req: PayloadRequest, clinicId: number) {
  await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
  return req.payload.findByID({
    collection: 'clinics',
    id: clinicId,
    depth: 0,
    overrideAccess: false,
    req,
    select: { profileRevision: true },
  })
}

const describeImage = (image: ClinicMedia) => ({
  id: image.id,
  status: image.status,
  alt: image.alt ?? '',
  captionText: richTextToPlainText(image.caption),
  ...(typeof image.width === 'number' ? { width: image.width } : {}),
  ...(typeof image.height === 'number' ? { height: image.height } : {}),
})

export async function readPlatformClinicGallery(req: PayloadRequest, clinicId: number, draftPage = 1) {
  await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
  const { items, revision } = await readAuthorizedClinicGallery(req, clinicId)
  const drafts = await req.payload.find({
    collection: 'clinicMedia',
    depth: 0,
    limit: clinicGalleryConstraints.maxItems,
    page: draftPage,
    overrideAccess: false,
    req,
    sort: '-id',
    where: { and: [{ clinic: { equals: clinicId } }, { status: { equals: 'draft' } }] },
  })
  return {
    clinicId,
    revision,
    items: items.map(describeImage),
    drafts: drafts.docs.map(describeImage),
    nextDraftPage: drafts.nextPage ?? null,
  }
}

export async function readPlatformClinicGalleryImage(req: PayloadRequest, clinicId: number, mediaId: number) {
  await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
  const { items } = await readAuthorizedClinicGallery(req, clinicId)
  if (!items.some((item) => item.id === mediaId)) throw new APIError('Gallery image not found.', 404)
  return { clinicId, mediaId, ...(await readStoredImage(req, 'clinicMedia', mediaId)) }
}

export async function uploadPlatformClinicGalleryDraft(
  req: PayloadRequest,
  clinicId: number,
  input: ClinicGalleryUploadInput,
  file: RequestFile,
) {
  await requirePlatformClinicAccess(req, clinicId)
  const media = (await req.payload.create({
    collection: 'clinicMedia',
    context: { clinicGalleryUpload: true },
    data: {
      clinic: clinicId,
      alt: input.alt,
      ...(input.captionText
        ? {
            caption: preserveOrCanonicalizeDescription({
              existing: null,
              nextText: input.captionText,
            }) as ClinicMedia['caption'],
          }
        : {}),
    },
    depth: 0,
    file: file as never,
    overrideAccess: false,
    req,
  } as Parameters<Payload['create']>[0])) as ClinicMedia
  return { clinicId, ...describeImage(media) }
}

/** Add one existing clinic image through the same revision-protected gallery command as the dashboard. */
export async function appendPlatformClinicGalleryMedia(
  req: PayloadRequest,
  mediaId: number,
  options?: PlatformStaffLookupOptions,
) {
  await requireCurrentPlatformStaff(req, options)
  const media = await req.payload.findByID({
    collection: 'clinicMedia',
    id: mediaId,
    depth: 0,
    overrideAccess: false,
    req,
  })
  const clinicId = relationId(media.clinic)
  if (clinicId === null) throw new APIError('The clinic image has no owner.', 422)
  await req.payload.findByID({ collection: 'clinics', id: clinicId, depth: 0, overrideAccess: false, req })
  const { snapshot } = await readClinicGallerySnapshot(req, clinicId)
  if (snapshot.items.some((item) => item.id === String(mediaId))) return snapshot
  const input = clinicGallerySaveInputSchema.safeParse({
    expectedRevision: snapshot.revision,
    items: [
      ...snapshot.items.map(({ id, alt, captionText }) => ({
        mediaId: id,
        alt,
        ...(captionText ? { captionText } : {}),
      })),
      { mediaId: String(mediaId), alt: media.alt ?? '', captionText: richTextToPlainText(media.caption) },
    ],
  })
  if (!input.success) {
    const rejection = getClinicGallerySaveRejection(input.error)
    if (!rejection) throw new APIError('Review the clinic gallery and try adding the image again.', 422)
    if (rejection.kind === 'full') {
      throw new APIError(
        'The clinic gallery is full. Open the clinic in Clinics. In General → Profile Gallery, remove an image from the gallery and save the clinic.',
        422,
      )
    }

    const image = rejection.index < snapshot.items.length ? `gallery image ${rejection.index + 1}` : 'this image'
    if (rejection.kind === 'missing-alt') {
      throw new APIError(`Add alt text to ${image} and save it before trying again.`, 422)
    }
    const label = rejection.kind === 'alt-too-long' ? 'alt text' : 'caption'
    throw new APIError(`Shorten the ${label} for ${image} to ${rejection.maximum} characters or fewer.`, 422)
  }
  return (await saveClinicGallery(req, clinicId, input.data)).snapshot
}
