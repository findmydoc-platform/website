import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionAfterOperationHook,
  CollectionBeforeDeleteHook,
  CollectionBeforeOperationHook,
  PayloadRequest,
} from 'payload'
import { normalizeNativeFinalWriteOperation } from '@/access/nativeFinalOperation'
import { isReviewPubliclyVisible } from '@/collections/reviews/publicProjection'
import {
  ratingCollections,
  ratingRelation,
  updateRatingTargets,
  type RatingTarget,
} from '@/collections/reviews/ratings'

type RatingSource = Parameters<typeof isReviewPubliclyVisible>[0]
type Operation = {
  projected: boolean
  deleting: Map<string, RatingSource>
  targets?: Map<string, RatingTarget>
}
const operations = new WeakMap<PayloadRequest, Operation>()

function getEntityId(entity: unknown): string | number | null {
  const id = entity && typeof entity === 'object' && 'id' in entity ? entity.id : entity
  return typeof id === 'string' || typeof id === 'number' ? id : null
}

async function readSource(req: PayloadRequest, id: number | string) {
  return req.payload.findByID({
    collection: 'reviews',
    id,
    depth: 0,
    overrideAccess: true,
    req,
    trash: true,
    select: {
      clinic: true,
      doctor: true,
      treatment: true,
      publicMeasure: true,
      status: true,
      withdrawalState: true,
      deletedAt: true,
      starRating: true,
    },
  })
}

export const prepareRatingOperation: CollectionBeforeOperationHook = ({ operation, args, req }) => {
  if (!normalizeNativeFinalWriteOperation(operation)) return args
  operations.delete(req)
  if (req.context.skipHooks) return args
  const projected = ('select' in args && Boolean(args.select)) || (operation === 'delete' && args.depth !== 0)
  const bulk = 'where' in args && Boolean(args.where)
  if (projected || bulk) operations.set(req, { projected, deleting: new Map(), targets: bulk ? new Map() : undefined })
  return args
}

export const saveProjectedDeletion: CollectionBeforeDeleteHook = async ({ req, id }) => {
  const operation = operations.get(req)
  if (operation?.projected) operation.deleting.set(String(id), await readSource(req, id))
}

async function updateRatings(req: PayloadRequest, current?: RatingSource, previous?: RatingSource) {
  const next = current && isReviewPubliclyVisible(current) ? current : undefined
  const prior = previous && isReviewPubliclyVisible(previous) ? previous : undefined
  const deferred = operations.get(req)?.targets
  const targets = deferred ?? new Map<string, RatingTarget>()
  for (const collection of ratingCollections) {
    const field = ratingRelation[collection]
    const currentId = getEntityId(next?.[field])
    const previousId = getEntityId(prior?.[field])
    const sameTarget = String(currentId) === String(previousId)
    if (sameTarget && next?.starRating === prior?.starRating) continue
    for (const id of sameTarget ? [currentId] : [previousId, currentId]) {
      if (id === null) continue
      targets.set(collection + ':' + id, { collection, id })
    }
  }
  if (!deferred) await updateRatingTargets(req, Array.from(targets.values()))
}

export const updateAverageRatingsAfterChange: CollectionAfterChangeHook = async ({ data, doc, previousDoc, req }) => {
  if (req.context.skipHooks) return doc
  let source: RatingSource = doc
  if (operations.get(req)?.projected) source = await readSource(req, doc.id)
  else if (isReviewPubliclyVisible(doc)) {
    for (const field of Object.values(ratingRelation)) {
      if (doc[field] !== null) continue
      const prior = getEntityId(previousDoc?.[field])
      if (prior === null || (data[field] != null && String(getEntityId(data[field])) !== String(prior))) {
        source = await readSource(req, doc.id)
        break
      }
      source = { ...source, [field]: prior }
    }
  }
  await updateRatings(req, source, previousDoc)
  return doc
}

export const updateAverageRatingsAfterDelete: CollectionAfterDeleteHook = async ({ doc, id, req }) => {
  if (req.context.skipHooks) return doc
  await updateRatings(req, undefined, operations.get(req)?.deleting.get(String(id)) ?? doc)
  return doc
}

export const finalizeRatingOperation: CollectionAfterOperationHook = async ({ operation, req, result }) => {
  if (!normalizeNativeFinalWriteOperation(operation)) return result
  const targets = operations.get(req)?.targets
  operations.delete(req)
  if (targets) await updateRatingTargets(req, Array.from(targets.values()))
  return result
}
