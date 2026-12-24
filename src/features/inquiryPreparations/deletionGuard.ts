import { APIError, type CollectionBeforeDeleteHook, type Where } from 'payload'
import { withPreparationStorage } from './context'

export function pendingSelectionWhere(selection: Where): Where {
  return {
    and: [
      { submittedInquiry: { exists: false } },
      { expiresAt: { greater_than: new Date().toISOString() } },
      selection,
    ],
  }
}

export const guardPreparedSelection: CollectionBeforeDeleteHook = async ({ collection, id, req }) => {
  const field = collection.slug === 'doctors' ? 'doctor' : 'treatment'
  const { docs } = await withPreparationStorage(req, () =>
    req.payload.find({
      collection: 'inquiryPreparations',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      pagination: false,
      req,
      select: { expiresAt: true },
      where: pendingSelectionWhere({ [field]: { equals: id } }),
    }),
  )
  if (docs.length)
    throw new APIError(
      'A pending inquiry still references this record. Try deleting it after the inquiry expires.',
      409,
    )
}
