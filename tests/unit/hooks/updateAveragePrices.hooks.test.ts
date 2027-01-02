import { beforeEach, describe, it, expect, vi } from 'vitest'
import type { SanitizedCollectionConfig, PayloadRequest } from 'payload'
import type { Clinictreatment } from '@/payload-types'
import {
  prepareAveragePrices,
  collectPriceChange,
  collectPriceDeletion,
  updateAveragePrices,
} from '@/collections/ClinicTreatments/hooks/updateAveragePrices'
import { createMockPayload, createMockReq } from '../helpers/testHelpers'

const lock = vi.hoisted(() => vi.fn())
vi.mock('@/features/clinicNotifications/authorizationBarrier', () => ({ guardClinicAuthorizationKeys: lock }))

beforeEach(() => {
  lock.mockReset()
})

const collection = { slug: 'clinictreatments' } as SanitizedCollectionConfig
const offer: Clinictreatment = {
  active: true,
  id: 1,
  treatment: 10,
  clinic: 2,
  price: 0,
  createdAt: '2023-01-01',
  updatedAt: '2023-01-02',
}

function fixture(prices: unknown[] = [], averagePrice: number | null = 100) {
  const payload = createMockPayload()
  payload.find.mockResolvedValue({ docs: prices.map((price) => ({ price })) })
  payload.findByID.mockResolvedValue({ id: 10, averagePrice })
  payload.update.mockImplementation(async ({ req, context }) => {
    req.context = context
    return {}
  })
  const req = createMockReq(null, payload)
  return { payload, req }
}

function begin(req: PayloadRequest, operation: 'update' | 'delete' | 'read', args: Record<string, unknown> = {}) {
  return prepareAveragePrices({ req, operation, args, context: req.context, collection } as Parameters<
    typeof prepareAveragePrices
  >[0])
}

function finish(
  req: PayloadRequest,
  operation: 'updateByID' | 'deleteByID' | 'update' | 'delete' | 'find',
  result: unknown,
) {
  return updateAveragePrices({ req, operation, result, collection, args: {} } as Parameters<
    typeof updateAveragePrices
  >[0])
}

async function change(
  req: PayloadRequest,
  previousDoc: Clinictreatment,
  doc: Clinictreatment,
  data: Partial<Clinictreatment> = doc,
) {
  await begin(req, 'update', { id: doc.id, select: 'price' in doc ? undefined : { updatedAt: true } })
  const result = await collectPriceChange({
    doc,
    req,
    data,
    context: req.context,
    operation: 'update',
    previousDoc,
    collection,
  })
  return finish(req, 'updateByID', result)
}

async function remove(req: PayloadRequest, doc: Clinictreatment) {
  await begin(req, 'delete', { id: doc.id })
  const result = await collectPriceDeletion({ doc, req, context: req.context, id: doc.id, collection })
  return finish(req, 'deleteByID', result)
}

describe('Clinic treatment average price hooks', () => {
  it('does not read offers or update the treatment for a text edit on a free offer', async () => {
    const { payload, req } = fixture()
    await change(req, offer, { ...offer, offerDetails: { summary: 'Updated offer' } })

    expect(lock).not.toHaveBeenCalled()
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.findByID).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('ignores price and treatment changes to inactive offers, including deletion', async () => {
    const { payload, req } = fixture()
    const previousDoc = { ...offer, active: false }
    const doc = { ...previousDoc, price: 99, treatment: 11 }
    await change(req, previousDoc, doc)
    await remove(req, doc)

    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('includes zero prices and reads all active offers inside the original request', async () => {
    const { req, payload } = fixture([0, 100])
    await change(req, { ...offer, price: 100 }, offer)

    expect(req.context.skipHooks).toBeUndefined()
    expect(lock).toHaveBeenCalledWith(req, ['notification-authorization:treatment:10'])
    expect(lock).toHaveBeenCalledBefore(payload.find)
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clinictreatments',
        req,
        depth: 0,
        pagination: false,
        limit: 0,
        select: { price: true },
        overrideAccess: true,
        where: { and: [{ treatment: { equals: 10 } }, { active: { equals: true } }] },
      }),
    )
    expect(payload.findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'treatments',
        id: 10,
        req,
        overrideAccess: true,
        depth: 0,
        select: { averagePrice: true },
      }),
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'treatments',
        id: 10,
        req,
        overrideAccess: true,
        context: expect.objectContaining({ skipHooks: true }),
        data: { averagePrice: 50 },
        depth: 0,
        select: { averagePrice: true },
      }),
    )
  })

  it('excludes negative, nonfinite and non-number prices', async () => {
    const { req, payload } = fixture([-10, NaN, Infinity, 12.345, '100', 200])
    await change(req, offer, { ...offer, price: 200 })
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ data: { averagePrice: 200 } }))
  })

  it('includes legacy floating-point noise but excludes sub-cent prices from the mean', async () => {
    const { req, payload } = fixture([0.1 + 0.2, 0.5, 0.005])
    await change(req, offer, { ...offer, price: 0.5 })
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ data: { averagePrice: 0.4 } }))
  })

  it('leaves the mean untouched when an old price is normalized to the same cents', async () => {
    const { req, payload } = fixture()
    await change(req, { ...offer, price: 0.1 + 0.2 }, { ...offer, price: 0.3 })
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('counts zero prices left after deletion', async () => {
    const { req, payload } = fixture([0, 100])
    await remove(req, offer)
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ data: { averagePrice: 50 } }))
  })

  it('clears the stored average when no valid offers remain', async () => {
    const { req, payload } = fixture([null, -5, 'x'])
    await remove(req, offer)
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ data: { averagePrice: null } }))
  })

  it('leaves the stored average untouched when a new offer matches it', async () => {
    const { req, payload } = fixture([0, 100, 200])
    await change(req, { ...offer, active: false, price: 100 }, { ...offer, price: 100 })
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('discards the pending deletion when the treatment lock fails so finalization cannot replay it', async () => {
    const { req, payload } = fixture()
    const failure = new Error('Treatment lock failed')
    lock.mockRejectedValueOnce(failure)

    await expect(remove(req, offer)).rejects.toBe(failure)
    await finish(req, 'deleteByID', offer)
    expect(lock).toHaveBeenCalledTimes(1)
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('does not erase a valid average after a failed price query', async () => {
    const { req, payload } = fixture()
    const failure = new Error('Offer lookup failed')
    payload.find.mockRejectedValue(failure)

    await expect(remove(req, offer)).rejects.toBe(failure)
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('propagates a failed write and restores the outer hook context', async () => {
    const { req, payload } = fixture([0, 100])
    const failure = new Error('Treatment update failed')
    const original = req.context
    payload.update.mockImplementation(async ({ req, context }) => {
      req.context = context
      throw failure
    })

    await expect(change(req, { ...offer, price: 100 }, offer)).rejects.toBe(failure)
    expect(req.context).toBe(original)
  })

  it('counts an activation when the response projects out price and treatment', async () => {
    const { req, payload } = fixture([0], null)
    const doc = { id: offer.id, updatedAt: offer.updatedAt } as Clinictreatment
    const saved = await change(req, { ...offer, active: false }, doc, { active: true })

    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 10, data: { averagePrice: 0 } }))
    expect(payload.find).toHaveBeenCalledTimes(1)
    expect(saved).toEqual({ id: offer.id, updatedAt: offer.updatedAt })
  })

  it('calculates one final average for a bulk update of two offers for the same treatment', async () => {
    const { req, payload } = fixture([45, 45])
    const offers = [offer, { ...offer, id: 2, clinic: 3 }]
    await begin(req, 'update', { where: { treatment: { equals: 10 } } })
    const docs = await Promise.all(
      offers.map((previousDoc) =>
        collectPriceChange({
          doc: { ...previousDoc, price: 45 },
          req,
          data: { price: 45 },
          context: req.context,
          operation: 'update',
          previousDoc,
          collection,
        }),
      ),
    )
    await begin(req, 'read')
    await finish(req, 'find', { docs })
    expect(payload.find).not.toHaveBeenCalled()
    await finish(req, 'update', { docs, errors: [] })

    expect(payload.find).toHaveBeenCalledTimes(1)
    expect(payload.update).toHaveBeenCalledTimes(1)
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 10, data: { averagePrice: 45 } }))
  })

  it('clears the last contribution even when the delete response only includes the ID', async () => {
    const { req, payload } = fixture([], 0)
    payload.find.mockResolvedValueOnce({ docs: [offer] })
    const doc = { id: offer.id } as Clinictreatment
    await begin(req, 'delete', { id: offer.id, select: { id: true } })
    const result = await collectPriceDeletion({ doc, req, context: req.context, id: doc.id, collection })
    const removed = await finish(req, 'deleteByID', result)

    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 10, data: { averagePrice: null } }))
    expect(payload.find).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { equals: offer.id } } }))
    expect(removed).toEqual({ id: offer.id })
  })

  it('preserves fractional cents in the mean without rounding errors on valid input', async () => {
    const { req, payload } = fixture([12.34, 12.35], 12.34)
    await change(req, { ...offer, active: false }, { ...offer, price: 12.35 })
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ data: { averagePrice: 12.345 } }))
  })

  it('uses the scoped filter for a projected bulk deletion with no ID', async () => {
    const { req, payload } = fixture([], 0)
    const where = { and: [{ treatment: { equals: 10 } }, { id: { equals: 1 } }] }
    payload.find.mockResolvedValueOnce({ docs: [{ ...offer, active: false }] })
    await begin(req, 'delete', { id: undefined, where, select: { updatedAt: true } })
    const doc = { id: offer.id, updatedAt: offer.updatedAt } as Clinictreatment
    await collectPriceDeletion({ doc, req, context: req.context, id: doc.id, collection })
    await finish(req, 'delete', { docs: [doc], errors: [] })
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clinictreatments',
        req,
        where,
        overrideAccess: true,
        depth: 0,
        pagination: false,
        limit: 0,
        select: { active: true, price: true, treatment: true },
      }),
    )
  })

  it('updates both treatments when an active contribution moves at the same price', async () => {
    const { req, payload } = fixture()
    payload.find.mockResolvedValueOnce({ docs: [] }).mockResolvedValueOnce({ docs: [{ price: 0 }, { price: 50 }] })
    payload.findByID
      .mockResolvedValueOnce({ id: 10, averagePrice: 0 })
      .mockResolvedValueOnce({ id: 11, averagePrice: 50 })
    await change(req, offer, { ...offer, treatment: { id: 11 } as Clinictreatment['treatment'] })

    expect(lock).toHaveBeenCalledWith(req, [
      'notification-authorization:treatment:10',
      'notification-authorization:treatment:11',
    ])
    expect(lock).toHaveBeenCalledBefore(payload.find)
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 10, data: { averagePrice: null } }))
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 11, data: { averagePrice: 25 } }))
  })

  it('ignores malformed and removed contributions until they become eligible', async () => {
    const { req, payload } = fixture([0], null)
    const removed = { ...offer, deletedAt: '2023-01-03' }
    await change(req, { ...offer, price: -1 }, { ...offer, price: NaN })
    await remove(req, { ...offer, price: -1 })
    await change(req, { ...offer, treatment: 0 }, removed)
    await remove(req, { ...offer, treatment: null } as unknown as Clinictreatment)
    await remove(req, { ...offer, treatment: 1.5 })
    expect(payload.find).not.toHaveBeenCalled()

    await change(req, removed, { ...offer, deletedAt: null } as Clinictreatment)
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 10, data: { averagePrice: 0 } }))
  })

  it('does not process skipped changes or deletes on a reused request', async () => {
    const { req, payload } = fixture()
    await begin(req, 'update')
    await collectPriceChange({
      doc: offer,
      req,
      data: offer,
      context: req.context,
      operation: 'update',
      previousDoc: { ...offer, price: 55 },
      collection,
    })
    req.context.skipHooks = true
    await change(req, offer, { ...offer, price: 55 })
    await remove(req, offer)

    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('includes a contribution beyond the first thousand offers', async () => {
    const { req, payload } = fixture([...Array<number>(1000).fill(0), 1001])
    await change(req, offer, { ...offer, price: 1001 })
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ data: { averagePrice: 1 } }))
  })

  it('clears the last active contribution on deactivation', async () => {
    const { req, payload } = fixture([], 0)
    await change(req, offer, { ...offer, active: false })
    expect(payload.update).toHaveBeenCalledWith(expect.objectContaining({ id: 10, data: { averagePrice: null } }))
  })
})
