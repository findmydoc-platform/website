import { z } from 'zod'
import { clinicGalleryConstraints, clinicGalleryUploadInputSchema } from '@/features/clinicDashboard/gallery/contracts'
import {
  readPlatformClinicGallery,
  readPlatformClinicGalleryImage,
  uploadPlatformClinicGalleryDraft,
} from '@/features/clinicDashboard/gallery/platformGallery'
import {
  ClinicGalleryServiceError,
  deletePlatformClinicGalleryImage,
  editPlatformClinicGallery,
} from '@/features/clinicDashboard/gallery/service'
import { taskId, taskPagination } from './taskInputs'
import {
  defineGroupedTaskTool,
  defineTaskAction,
  defineTaskTool,
  McpTaskError,
  type TaskGrantSection,
} from './taskTools'

export const clinicGalleryGrantSection = {
  name: 'clinicGallery',
  label: 'Clinic gallery',
  description: 'Read or maintain the images on a clinic profile. Grant publication and file deletion separately.',
  grants: {
    read: {
      label: 'Read gallery',
      description: 'Read the ordered selection, draft metadata and selected image files.',
    },
    upload: { label: 'Upload draft images', description: 'Add image files to the clinic as drafts.' },
    update: { label: 'Edit gallery', description: 'Edit the selection, order, alternative text and captions.' },
    publish: {
      label: 'Publish gallery images',
      description: 'Use with Edit gallery to add images to the visible selection.',
    },
    delete: { label: 'Delete image files', description: 'Permanently remove an unreferenced clinic image file.' },
  },
} satisfies TaskGrantSection

const galleryTarget = { clinicId: taskId }
const expectedRevision = z.number().int().nonnegative().safe()
const mediaTarget = { ...galleryTarget, mediaId: taskId }
const galleryEdit = z.strictObject({
  ...galleryTarget,
  expectedRevision,
  items: z
    .array(z.strictObject({ mediaId: taskId, ...clinicGalleryUploadInputSchema.shape }))
    .max(clinicGalleryConstraints.maxItems),
})

// Base64 and the other JSON-RPC fields must fit the MCP transport's 4 MiB request body limit.
const maxUploadBytes = 3_100_000
const uploadImage = z.strictObject({
  ...galleryTarget,
  ...clinicGalleryUploadInputSchema.shape,
  name: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .refine((name) => ![...name].some((char) => char === '/' || char === '\\' || char.charCodeAt(0) < 32)),
  mimeType: z.enum(clinicGalleryConstraints.acceptedMimeTypes),
  base64: z
    .string()
    .min(4)
    .max(Math.ceil(maxUploadBytes / 3) * 4)
    .check(z.base64()),
})

function galleryError(error: unknown): never {
  if (error instanceof ClinicGalleryServiceError) {
    if (error.kind === 'conflict') throw new McpTaskError('conflict')
    if (error.kind === 'invalid-input' || error.kind === 'not-found') throw new McpTaskError('invalid_input')
  }
  throw error
}

export const clinicGalleryTools = [
  defineGroupedTaskTool(
    'readClinicGallery',
    'Read the revision, ordered selection and a page of draft images, or retrieve one selected published image file.',
    {
      read: defineTaskAction(
        ['clinicGallery.read'],
        z.strictObject({ ...galleryTarget, draftPage: taskPagination.page }),
        (req, { clinicId, draftPage }) => readPlatformClinicGallery(req, clinicId, draftPage).catch(galleryError),
      ),
      readImage: defineTaskAction(['clinicGallery.read'], z.strictObject(mediaTarget), (req, { clinicId, mediaId }) =>
        readPlatformClinicGalleryImage(req, clinicId, mediaId).catch(galleryError),
      ),
    },
  ),
  defineTaskTool(
    'uploadClinicGalleryImage',
    'Upload a clinic-owned image as a draft. Supply Base64-encoded bytes up to 3.1 MB before encoding.',
    defineTaskAction(
      ['clinicGallery.upload'],
      uploadImage,
      (req, { clinicId, name, mimeType, base64, alt, captionText }) => {
        const data = Buffer.from(base64, 'base64')
        if (data.length > maxUploadBytes) throw new McpTaskError('invalid_input')
        return uploadPlatformClinicGalleryDraft(
          req,
          clinicId,
          { alt, captionText },
          {
            name,
            mimetype: mimeType,
            size: data.length,
            data,
          },
        ).catch(galleryError)
      },
      { write: true },
    ),
  ),
  defineGroupedTaskTool(
    'updateClinicGallery',
    'Edit the ordered gallery using its current revision. Omitting text preserves it. To change the visible gallery, preview the selected clinic, images and order in chat and ask the operator before calling.',
    {
      update: defineTaskAction(
        ['clinicGallery.update'],
        galleryEdit.describe('Reorder, remove, or edit the metadata of images already in the gallery.'),
        (req, { clinicId, ...input }) => editPlatformClinicGallery(req, clinicId, input, false).catch(galleryError),
        { write: true },
      ),
      publish: defineTaskAction(
        ['clinicGallery.update', 'clinicGallery.publish'],
        galleryEdit.describe('Add images to the gallery. Every published image must have alternative text.'),
        (req, { clinicId, ...input }) => editPlatformClinicGallery(req, clinicId, input, true).catch(galleryError),
        { write: true },
      ),
    },
  ),
  defineTaskTool(
    'deleteClinicImage',
    'Permanently delete an unreferenced image of the selected clinic. Read the clinic gallery, show the selected file and ask the operator in chat before calling.',
    defineTaskAction(
      ['clinicGallery.delete'],
      z.strictObject({ ...mediaTarget, expectedRevision }),
      (req, { clinicId, mediaId, expectedRevision }) =>
        deletePlatformClinicGalleryImage(req, clinicId, mediaId, expectedRevision).catch(galleryError),
      { write: true },
    ),
  ),
]
