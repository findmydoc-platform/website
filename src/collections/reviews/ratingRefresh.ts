import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { executeRevalidationPlan, planRevalidation } from '@/utilities/cacheRevalidation'
import { ratingBatchSize, type RatingCollection, type writeRatingDifference } from './ratings'

const key = 'reviews:pending-rating-refresh:v1'
const publicClinic = z.strictObject({ id: z.int().positive(), slug: z.string().min(1) })
const refreshSchema = z
  .array(
    z.discriminatedUnion('collection', [
      publicClinic.extend({ collection: z.literal('clinics') }),
      z.strictObject({ collection: z.literal('doctors'), id: z.int().positive(), clinic: publicClinic.nullable() }),
      z.strictObject({ collection: z.literal('treatments'), id: z.int().positive() }),
    ]),
  )
  .max(ratingBatchSize)
type Refresh = z.infer<typeof refreshSchema>[number]
type Pending = { id: number; data: unknown }

export async function pendingRatingRefresh(req: PayloadRequest) {
  const result = await req.payload.find({
    collection: 'payload-kv',
    depth: 0,
    pagination: false,
    limit: 1,
    overrideAccess: true,
    req,
    where: { key: { equals: key } },
  })
  return result.docs[0]
}

export async function stageRatingRefresh(
  req: PayloadRequest,
  collection: RatingCollection,
  changed: Awaited<ReturnType<typeof writeRatingDifference>>[],
) {
  if (!changed.length) return null
  const refresh: Refresh[] = []
  if (collection === 'doctors') {
    const doctors = changed.map((doc) => {
      const clinic = 'clinic' in doc ? doc.clinic : null
      return { id: doc.id, clinicId: typeof clinic === 'number' ? clinic : clinic?.id }
    })
    const ids = [...new Set(doctors.map(({ clinicId }) => clinicId).filter((id) => id !== undefined))]
    const clinics = ids.length
      ? await req.payload.find({
          collection: 'clinics',
          where: { id: { in: ids }, status: { equals: 'approved' } },
          limit: ids.length,
          pagination: false,
          depth: 0,
          req,
          overrideAccess: true,
          select: { id: true, slug: true },
        })
      : { docs: [] }
    const byId = new Map(clinics.docs.map(({ id, slug }) => [id, { id, slug }]))
    for (const { id, clinicId } of doctors) {
      refresh.push({ collection, id, clinic: clinicId ? (byId.get(clinicId) ?? null) : null })
    }
  } else {
    for (const doc of changed) {
      if (collection === 'treatments') refresh.push({ collection, id: doc.id })
      else {
        if (!('status' in doc)) throw new Error('Missing visibility for updated clinic.')
        if (doc.status === 'approved') refresh.push({ collection, id: doc.id, slug: doc.slug })
      }
    }
  }
  if (!refresh.length) return null
  return req.payload.create({
    collection: 'payload-kv',
    req,
    overrideAccess: true,
    depth: 0,
    data: { key, data: refreshSchema.parse(refresh) },
  })
}

export async function flushRatingRefresh(req: PayloadRequest, pending: Pending) {
  const tags = new Set<string>()
  const paths = new Set<string>()
  let failed = false
  for (const target of refreshSchema.parse(pending.data)) {
    const { collection, id } = target
    const plan = planRevalidation({
      kind: 'clinic-surface',
      collection,
      operation: collection === 'clinics' ? 'update' : 'related-update',
      source: { kind: 'payload-hook', id: collection + ':' + id },
      subject: {
        id,
        ...(target.collection === 'clinics' ? { slug: target.slug, status: 'approved' as const } : {}),
        ...(target.collection === 'doctors' && target.clinic
          ? { clinicIds: [target.clinic.id], clinicSlugs: [target.clinic.slug] }
          : {}),
      },
    })
    const result = executeRevalidationPlan(
      {
        ...plan,
        tags: plan.tags.filter((tag) => !tags.has(tag)),
        paths: plan.paths.filter((path) => !paths.has(path)),
      },
      { logger: req.payload.logger },
    )
    if (result.failures.length) failed = true
    for (const tag of plan.tags) tags.add(tag)
    for (const path of plan.paths) paths.add(path)
  }
  if (failed) throw new Error('Public rating refresh is incomplete.')
  await req.payload.delete({ collection: 'payload-kv', id: pending.id, req, overrideAccess: true, depth: 0 })
}
