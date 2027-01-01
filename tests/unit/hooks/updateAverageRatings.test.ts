import { describe, expect, it, vi } from 'vitest'
import type { PayloadRequest, SanitizedCollectionConfig } from 'payload'
import {
  updateAverageRatingsAfterChange,
  updateAverageRatingsAfterDelete,
} from '@/hooks/calculations/updateAverageRatings'

type ReviewDoc = {
  id: string | number
  clinic?: unknown
  doctor?: unknown
  treatment?: unknown
  starRating?: unknown
  status?: string
}

const mockCollection = { slug: 'reviews' } as unknown as SanitizedCollectionConfig

const createReq = () => {
  const reviews = vi.fn()
  const payload = {
    find: vi.fn(async (args) =>
      args.collection === 'reviews'
        ? reviews(args)
        : { docs: args.where.id.in.map((id: number) => ({ id, averageRating: 4.5 })) },
    ),
    findByID: vi.fn(),
    update: vi.fn(),
    logger: {
      info: vi.fn(),
      error: vi.fn(),
    },
  }

  const req = {
    payload,
    context: {},
  } as unknown as PayloadRequest

  return { payload, req, reviews }
}

describe('updateAverageRatings hooks', () => {
  it('counts all 2,000 public reviews even when the first thousand disagree with the second', async () => {
    const { payload, req, reviews } = createReq()
    const rows = Array.from({ length: 2000 }, (_, index) => ({ id: index + 1, starRating: index < 1000 ? 1 : 5 }))
    reviews.mockImplementation(async ({ where, limit }) => {
      const cursor = where.and.find((condition: { id?: unknown }) => condition.id)?.id.greater_than ?? 0
      return { docs: rows.filter(({ id }) => id > cursor).slice(0, limit) }
    })
    const doc: ReviewDoc = { id: 2000, clinic: 40, status: 'approved', starRating: 5 }
    await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data: {},
      doc,
      operation: 'create',
      previousDoc: undefined,
      req,
    })

    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'clinics', id: 40, data: { averageRating: 3 }, req }),
    )
    for (const [query] of reviews.mock.calls) {
      expect(query).toMatchObject({
        collection: 'reviews',
        depth: 0,
        req,
        sort: 'id',
        where: {
          and: expect.arrayContaining([
            { clinic: { equals: 40 } },
            { status: { equals: 'approved' } },
            { deletedAt: { exists: false } },
            { withdrawalState: { equals: 'active' } },
            { publicMeasure: { in: ['none', 'context', 'redaction', 'placeholder'] } },
          ]),
        },
      })
      expect(query.limit).toBeGreaterThan(0)
      expect(query.limit).toBeLessThanOrEqual(1000)
      expect(query.select).toEqual({ id: true, starRating: true })
    }
  })

  it('counts shared and disjoint contributions once per matching relation in a single scan', async () => {
    const { payload, req, reviews } = createReq()
    const rows = [
      { id: 1, clinic: 31, doctor: 31, treatment: 31, starRating: 4 },
      { id: 2, clinic: 31, doctor: 99, treatment: 99, starRating: 2 },
      { id: 3, clinic: 99, doctor: 31, treatment: 99, starRating: 3 },
      { id: 4, clinic: 99, doctor: 99, treatment: 31, starRating: 1 },
    ]
    reviews.mockResolvedValue({ docs: rows })
    await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data: {},
      doc: { ...rows[0], status: 'approved' },
      operation: 'create',
      previousDoc: undefined,
      req,
    })
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'clinics', id: 31, data: { averageRating: 3 } }),
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'doctors', id: 31, data: { averageRating: 3.5 } }),
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'treatments', id: 31, data: { averageRating: 2.5 } }),
    )
    const scans = reviews.mock.calls.map(([args]) => args).filter(({ collection }) => collection === 'reviews')
    expect(scans).toEqual([
      expect.objectContaining({
        req,
        depth: 0,
        select: { id: true, starRating: true, clinic: true, doctor: true, treatment: true },
        where: {
          and: expect.arrayContaining([
            { or: [{ clinic: { equals: 31 } }, { doctor: { equals: 31 } }, { treatment: { equals: 31 } }] },
          ]),
        },
      }),
    ])
  })

  it('only updates targets whose public contribution changed, including the previous relations', async () => {
    const { payload, req, reviews } = createReq()
    reviews.mockResolvedValue({
      docs: [
        { id: 21, clinic: 41, treatment: 200, starRating: 3.5 },
        { id: 22, clinic: 42, treatment: 301, starRating: 4.25 },
        { id: 23, clinic: 80, treatment: 301, starRating: 3.5 },
      ],
    })
    payload.update.mockImplementation(async ({ context }) => {
      req.context = context
      return {}
    })

    const doc = { id: 10, clinic: { id: 42 }, doctor: { id: 7 }, treatment: 301, status: 'approved', starRating: 3.5 }
    const previousDoc = { ...doc, clinic: 41, doctor: '7', treatment: 999 }
    const result = await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data: {},
      doc,
      operation: 'update',
      previousDoc,
      req,
    })

    expect(result).toBe(doc)
    expect(req.context.skipHooks).toBeUndefined()
    expect(reviews).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        select: { id: true, starRating: true, clinic: true, treatment: true },
        where: {
          and: expect.arrayContaining([{ or: [{ clinic: { in: [41, 42] } }, { treatment: { in: [999, 301] } }] }]),
        },
      }),
    )
    expect(payload.update).toHaveBeenCalledTimes(4)
    for (const [collection, id, averageRating] of [
      ['clinics', 41, 3.5],
      ['clinics', 42, 4.25],
      ['treatments', 301, 3.875],
      ['treatments', 999, null],
    ]) {
      expect(payload.update).toHaveBeenCalledWith(
        expect.objectContaining({
          collection,
          id,
          data: { averageRating },
          context: { skipHooks: true },
          overrideAccess: true,
          req,
        }),
      )
    }
  })

  it.each([
    { before: { comment: 'original' }, after: { comment: 'edited', publicMeasure: 'placeholder' } },
    { before: { status: 'pending' }, after: { status: 'rejected', starRating: 1 } },
    { before: { publicMeasure: 'removed' }, after: { withdrawalState: 'withdrawn' } },
    { before: { deletedAt: '2026-01-01' }, after: { status: 'pending', clinic: 99 } },
  ])('skips non-contributing edits $before to $after', async ({ before, after }) => {
    const { payload, req } = createReq()
    const source = { id: 10, clinic: 41, status: 'approved', starRating: 4 }
    await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data: {},
      doc: { ...source, ...after },
      operation: 'update',
      previousDoc: { ...source, ...before },
      req,
    })
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.findByID).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('skips a text edit when the populated response hides a trashed doctor', async () => {
    const { payload, req, reviews } = createReq()
    reviews.mockResolvedValue({ docs: [] })
    const previousDoc = {
      id: 8,
      clinic: 9,
      doctor: 10,
      treatment: 11,
      status: 'approved',
      starRating: 3.75,
      comment: 'Original',
    }
    const data = { comment: 'Edited' }
    const doc = { ...previousDoc, ...data, doctor: null }
    const result = await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data,
      doc,
      operation: 'update',
      previousDoc,
      req,
    })
    expect(result).toBe(doc)
    expect(doc.doctor).toBeNull()
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.findByID).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('uses the stored IDs on a move to a hidden doctor without changing the response', async () => {
    const { payload, req, reviews } = createReq()
    const previousDoc = { id: 8, clinic: 9, doctor: 10, treatment: 11, status: 'approved', starRating: 3.75 }
    const current = { ...previousDoc, doctor: 12 }
    const doc = { ...current, doctor: null }
    payload.findByID.mockResolvedValue(current)
    reviews.mockResolvedValue({ docs: [current] })
    const result = await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data: { doctor: 12 },
      doc,
      operation: 'update',
      previousDoc,
      req,
    })
    expect(result).toBe(doc)
    expect(doc.doctor).toBeNull()
    expect(payload.findByID).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ collection: 'reviews', id: 8, depth: 0, req }),
    )
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'doctors', id: 10, data: { averageRating: null } }),
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'doctors', id: 12, data: { averageRating: 3.75 }, trash: true, req }),
    )
  })

  it('recomputes a decimal star edit on the same target', async () => {
    const { payload, req, reviews } = createReq()
    reviews.mockResolvedValue({ docs: [{ id: 17, starRating: 3.75 }] })
    const doc = { id: 17, clinic: 12, status: 'approved', starRating: 3.75 }
    await updateAverageRatingsAfterChange({
      collection: mockCollection,
      context: req.context,
      data: { starRating: 3.75 },
      doc,
      operation: 'update',
      previousDoc: { ...doc, starRating: 4.5 },
      req,
    })
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ collection: 'clinics', id: 12, data: { averageRating: 3.75 } }),
    )
  })

  it('does not rewrite an unchanged decimal average after a public deletion', async () => {
    const { payload, req, reviews } = createReq()
    reviews.mockResolvedValue({
      docs: [
        { id: 21, starRating: 4.25 },
        { id: 22, starRating: 4.75 },
      ],
    })
    await updateAverageRatingsAfterDelete({
      collection: mockCollection,
      context: req.context,
      doc: { id: 12, clinic: 33, status: 'approved', starRating: 4.5 },
      id: 12,
      req,
    })
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clinics',
        where: { id: { in: [33] } },
        select: { id: true, averageRating: true },
        depth: 0,
        req,
      }),
    )
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('skips an approved review only while nested hooks are disabled', async () => {
    const { payload, req, reviews } = createReq()
    const doc = {
      id: 11,
      clinic: 33,
      status: 'approved',
      withdrawalState: 'active',
      publicMeasure: 'none',
      starRating: 3.75,
    }
    reviews.mockResolvedValue({ docs: [{ id: doc.id, starRating: doc.starRating }] })
    const create = () =>
      updateAverageRatingsAfterChange({
        collection: mockCollection,
        context: req.context,
        data: doc,
        doc,
        operation: 'create',
        previousDoc: undefined,
        req,
      })

    req.context = { skipHooks: true }
    expect(await create()).toBe(doc)
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.findByID).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()

    req.context = {}
    expect(await create()).toBe(doc)
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ collection: 'clinics', id: 33, data: { averageRating: 3.75 } }),
    )
  })

  it.each([
    { detail: 'missing link', docs: [{ id: 1, clinic: 33, starRating: 4 }] },
    { detail: 'unrelated row', docs: [{ id: 1, clinic: 34, doctor: 35, starRating: 4 }] },
    {
      detail: 'repeated row',
      docs: [
        { id: 1, clinic: 33, doctor: 35, starRating: 4 },
        { id: 1, clinic: 33, doctor: 35, starRating: 4 },
      ],
    },
  ])('does not publish partial averages after a $detail', async ({ docs }) => {
    const { payload, req, reviews } = createReq()
    reviews.mockResolvedValue({ docs })
    await expect(
      updateAverageRatingsAfterDelete({
        collection: mockCollection,
        context: req.context,
        doc: { id: 12, status: 'approved', clinic: 33, doctor: 32 },
        id: 12,
        req,
      }),
    ).rejects.toThrow()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it.each(['read', 'missing rating', 'write'])('preserves the source transaction on a failed %s', async (failure) => {
    const { payload, req, reviews } = createReq()
    if (failure === 'read') reviews.mockRejectedValueOnce(new Error('read failed'))
    else reviews.mockResolvedValueOnce({ docs: [{ id: 8, starRating: failure === 'missing rating' ? null : 3.75 }] })
    payload.update.mockRejectedValueOnce(new Error('write failed'))
    const context = req.context
    await expect(
      updateAverageRatingsAfterDelete({
        collection: mockCollection,
        context,
        doc: { id: 12, status: 'approved', clinic: 33 },
        id: 12,
        req,
      }),
    ).rejects.toThrow()
    expect(payload.update).toHaveBeenCalledTimes(failure === 'write' ? 1 : 0)
    expect(req.context).toBe(context)
  })
})
