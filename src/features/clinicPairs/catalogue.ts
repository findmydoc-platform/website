import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type PayloadRequest,
} from 'payload'
import { guardClinicAuthorizationKeys } from '@/features/clinicNotifications/authorizationBarrier'

const catalogueKey = (id: number | string) => `notification-authorization:treatment:${id}`

export async function protectCatalogueOffer(req: PayloadRequest, id: number) {
  await guardClinicAuthorizationKeys(req, [catalogueKey(id)])
  const current = await req.payload.find({
    collection: 'treatments',
    where: { id: { equals: id } },
    depth: 0,
    limit: 1,
    req,
    overrideAccess: true,
    select: { updatedAt: true },
  })
  if (!current.docs.length) throw new APIError('Select a current treatment.', 422)
}

async function protectReferencedTreatment(req: PayloadRequest, id: number | string) {
  await guardClinicAuthorizationKeys(req, [catalogueKey(id)])
  const offers = await req.payload.find({
    collection: 'clinictreatments',
    where: { treatment: { equals: id } },
    depth: 0,
    limit: 1,
    req,
    overrideAccess: true,
    select: { treatment: true },
  })
  if (offers.docs.length) throw new APIError('Remove the clinic offers before deleting this treatment.', 409)
}

export const guardTreatmentTrash: CollectionBeforeChangeHook = async ({ data, originalDoc, req }) => {
  if (originalDoc && !originalDoc.deletedAt && data.deletedAt) await protectReferencedTreatment(req, originalDoc.id)
  return data
}

export const guardTreatmentDelete: CollectionBeforeDeleteHook = async ({ req, id }) =>
  protectReferencedTreatment(req, id)
