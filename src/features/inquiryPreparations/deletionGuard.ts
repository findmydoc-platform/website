import { APIError, type CollectionBeforeDeleteHook } from 'payload'
import { withPreparationStorage } from './context'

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
      where: {
        and: [
          { [field]: { equals: id } },
          { submittedInquiry: { exists: false } },
          { expiresAt: { greater_than: new Date().toISOString() } },
        ],
      },
    }),
  )
  if (docs.length)
    throw new APIError(
      'A pending inquiry still references this record. Try deleting it after the inquiry expires.',
      409,
    )
}
