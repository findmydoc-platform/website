import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type Where,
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

export const scopeCatalogueRemoval: CollectionBeforeOperationHook<'treatments'> = async ({ args, req, operation }) => {
  const input = args as { id?: number | string; where?: Where; data?: { deletedAt?: unknown }; trash?: boolean }
  if (
    input.id != null ||
    !input.where ||
    (operation !== 'delete' && !(operation === 'update' && input.data?.deletedAt))
  )
    return
  const result = await req.payload.find({
    collection: 'treatments',
    where: input.where,
    req,
    depth: 0,
    limit: 2,
    trash: input.trash,
    overrideAccess: true,
    select: { updatedAt: true },
  })
  if (result.docs.length > 1) throw new APIError('Remove one catalogue treatment at a time.', 409)
  input.where = { and: [input.where, { id: { equals: result.docs[0]?.id ?? -1 } }] }
}
