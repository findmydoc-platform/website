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

export function lockCatalogueTreatments(req: PayloadRequest, ids: readonly (number | string)[]) {
  return guardClinicAuthorizationKeys(req, ids.map(catalogueKey))
}

export async function protectCatalogueOffer(req: PayloadRequest, id: number, previousId: number | null) {
  await lockCatalogueTreatments(req, previousId ? [previousId, id] : [id])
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
  await lockCatalogueTreatments(req, [id])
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
    pagination: false,
    limit: 0,
    trash: input.trash,
    overrideAccess: true,
    select: { updatedAt: true },
  })
  const ids = result.docs.map(({ id }) => id)
  if (ids.length > 1) {
    await lockCatalogueTreatments(req, ids)
    const offers = await req.payload.find({
      collection: 'clinictreatments',
      where: { treatment: { in: ids } },
      req,
      depth: 0,
      limit: 1,
      overrideAccess: true,
      select: { treatment: true },
    })
    if (offers.docs.length) throw new APIError('Remove the clinic offers before deleting these treatments.', 409)
  }
  input.where = { and: [input.where, { id: { in: ids.length ? ids : [-1] } }] }
}
