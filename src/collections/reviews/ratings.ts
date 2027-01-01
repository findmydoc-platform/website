import type { Review } from '@/payload-types'
import type { PayloadRequest } from 'payload'
import { buildPublicReviewWhere } from './publicProjection'

export const ratingCollections = ['clinics', 'doctors', 'treatments'] as const
export type RatingCollection = (typeof ratingCollections)[number]
export const ratingRelation = { clinics: 'clinic', doctors: 'doctor', treatments: 'treatment' } as const

export type RatingTarget = { collection: RatingCollection; id: number | string }
type StoredRating = RatingTarget & { averageRating?: number | null }
export type RatingDifference = RatingTarget & { before: number | null; after: number | null }
export const ratingBatchSize = 25

export async function readRatingDifferences(req: PayloadRequest, targets: StoredRating[]): Promise<RatingDifference[]> {
  if (!targets.length) return []
  const totals = targets.map((target) => ({ ...target, count: 0, sum: 0, compensation: 0 }))
  const groups = ratingCollections.flatMap((collection) => {
    const matches = totals.filter((target) => target.collection === collection)
    if (!matches.length) return []
    const field = ratingRelation[collection]
    const byId = new Map(matches.map((target) => [String(target.id), target]))
    const ids = matches.map(({ id }) => id)
    const where = { [field]: ids.length === 1 ? { equals: ids[0] } : { in: ids } }
    return [{ field, byId, where }]
  })
  const scope = groups.length === 1 ? groups[0]!.where : { or: groups.map(({ where }) => where) }
  const singleId = targets.length === 1 ? targets[0]!.id : undefined
  const fields = singleId === undefined ? Object.fromEntries(groups.map(({ field }) => [field, true])) : {}
  const limit = 500
  let cursor = 0
  for (;;) {
    const reviews = await req.payload.find({
      collection: 'reviews',
      where: buildPublicReviewWhere(scope, { id: { greater_than: cursor } }),
      depth: 0,
      limit,
      pagination: false,
      overrideAccess: true,
      sort: 'id',
      select: { id: true, starRating: true, ...fields },
      req,
    })
    for (const review of reviews.docs) {
      if (
        !Number.isSafeInteger(review.id) ||
        review.id <= cursor ||
        !Number.isFinite(review.starRating) ||
        review.starRating < 1 ||
        review.starRating > 5
      ) {
        throw new Error('Public review data is incomplete or out of order.')
      }
      cursor = review.id
      let matched = false
      for (const { field, byId } of groups) {
        const id = singleId ?? (review as Partial<Review>)[field]
        if (typeof id === 'undefined') throw new Error('Public review link was not selected.')
        const total = byId.get(String(id))
        if (!total) continue
        matched = true
        total.count++
        const value = review.starRating - total.compensation
        const next = total.sum + value
        total.compensation = next - total.sum - value
        total.sum = next
      }
      if (!matched) throw new Error('Public review does not match the requested targets.')
    }
    if (reviews.docs.length < limit) break
  }
  const differences: RatingDifference[] = []
  for (const { collection, id, averageRating, sum, count } of totals) {
    const before = averageRating ?? null
    const after = count ? sum / count : null
    if (before !== after) differences.push({ collection, id, before, after })
  }
  return differences
}

export async function updateRatingTargets(req: PayloadRequest, targets: RatingTarget[]) {
  for (let offset = 0; offset < targets.length; offset += ratingBatchSize) {
    const batch = targets.slice(offset, offset + ratingBatchSize)
    const stored: StoredRating[] = []
    for (const collection of ratingCollections) {
      const ids = batch.filter((target) => target.collection === collection).map(({ id }) => id)
      if (!ids.length) continue
      const result = await req.payload.find({
        collection,
        depth: 0,
        req,
        overrideAccess: true,
        trash: true,
        limit: ids.length,
        pagination: false,
        where: { id: { in: ids } },
        select: { id: true, averageRating: true },
      })
      for (const { id, averageRating } of result.docs) stored.push({ collection, id, averageRating })
    }
    const differences = await readRatingDifferences(req, stored)
    for (const difference of differences) await writeRatingDifference(req, difference)
  }
}

const doctorRatingWrites = new WeakMap<
  PayloadRequest,
  { id: RatingTarget['id']; transactionID: NonNullable<PayloadRequest['transactionID']> }
>()

export function isDoctorRatingWrite(req: PayloadRequest, doctorId: unknown) {
  const write = doctorRatingWrites.get(req)
  return write !== undefined && write.id === doctorId && write.transactionID === req.transactionID
}

export async function writeRatingDifference(req: PayloadRequest, { collection, id, after }: RatingDifference) {
  const parentContext = req.context
  if (collection === 'doctors' && req.transactionID != null) {
    if (doctorRatingWrites.has(req)) throw new Error('Nested doctor rating update.')
    doctorRatingWrites.set(req, { id, transactionID: req.transactionID })
  }
  try {
    return await req.payload.update({
      collection,
      id,
      data: { averageRating: after },
      depth: 0,
      trash: true,
      context: { ...parentContext, skipHooks: true },
      overrideAccess: true,
      req,
    })
  } finally {
    if (collection === 'doctors') doctorRatingWrites.delete(req)
    req.context = parentContext
  }
}
