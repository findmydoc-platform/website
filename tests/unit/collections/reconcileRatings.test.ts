import { en } from '@payloadcms/translations/languages/en'
import { revalidatePath, revalidateTag } from 'next/cache'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reconcileRatings } from '@/collections/reviews/reconcileRatings'
import { createMockPayload, createMockReq, type TestUser } from '../helpers/testHelpers'
import { mockUsers } from '../helpers/mockUsers'

const origin = 'https://website.example'
const path = '/api/reviews/reconcile-ratings'

const request = (input: unknown, user: TestUser = mockUsers.platform()) => {
  const payload = createMockPayload()
  const db = {
    beginTransaction: vi.fn().mockResolvedValue('attempt'),
    commitTransaction: vi.fn(),
    rollbackTransaction: vi.fn(),
    sessions: { attempt: {}, retry: {} },
  }
  Object.assign(payload, {
    db,
    config: { serverURL: origin, i18n: { fallbackLanguage: 'en', supportedLanguages: { en } } },
  })
  payload.findByID.mockResolvedValue({ role: 'admin' })
  const req = createMockReq(user, payload, {
    method: 'POST',
    url: origin + path,
    headers: new Headers({ origin, 'content-type': 'application/json' }),
    body: new Response(JSON.stringify(input)).body,
  })
  return { payload, req, db }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('rating reconciliation access', () => {
  it.each([
    { source: 'https://other.example', destination: origin },
    { source: origin, destination: 'https://other.example' },
    { source: 'https://other.example', destination: 'https://other.example' },
    { source: '', destination: origin },
  ])('rejects origin $source at destination $destination', async ({ source, destination }) => {
    const { payload, req } = request({ mode: 'apply', collection: 'clinics' })
    req.headers.set('origin', source)
    Object.assign(req, { url: destination + path })
    const response = await reconcileRatings(req)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'FORBIDDEN' })
    expect(payload.update).not.toHaveBeenCalled()
  })

  it.each(['method', 'query', 'content type', 'malformed JSON'])(
    'rejects invalid %s before opening a batch',
    async (part) => {
      const { db, req } = request({ mode: 'apply', collection: 'clinics' })
      if (part === 'method') Object.assign(req, { method: 'GET' })
      if (part === 'query') Object.assign(req, { url: origin + path + '?mode=apply' })
      if (part === 'content type') req.headers.delete('content-type')
      if (part === 'malformed JSON') Object.assign(req, { body: new Response('{').body })
      expect((await reconcileRatings(req)).status).toBe(400)
      expect(db.beginTransaction).not.toHaveBeenCalled()
    },
  )

  it('rejects an oversized body without a declared length before opening a batch', async () => {
    const input = { mode: 'apply', collection: 'clinics' }
    const { db, req } = request(input)
    Object.assign(req, { body: new Response(' '.repeat(2048) + JSON.stringify(input)).body })
    expect((await reconcileRatings(req)).status).toBe(413)
    expect(db.beginTransaction).not.toHaveBeenCalled()
  })

  it('fails closed when the current administrator role cannot be verified', async () => {
    const { payload, req } = request({ mode: 'apply', collection: 'clinics' })
    payload.findByID.mockRejectedValue(new Error('unavailable'))
    expect((await reconcileRatings(req)).status).toBe(403)
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it.each([
    { collection: 'patients' },
    { collection: 'clinics', afterId: -1 },
    { collection: 'clinics', batchSize: 0 },
    { collection: 'clinics', batchSize: 26 },
    { collection: 'clinics', mode: 'write' },
    { collection: 'clinics', mode: 'apply', averageRating: 5 },
  ])('rejects out-of-scope input %j before opening a batch', async (input) => {
    const { db, req } = request(input)
    expect((await reconcileRatings(req)).status).toBe(400)
    expect(db.beginTransaction).not.toHaveBeenCalled()
  })

  it.each([
    { user: mockUsers.anonymous(), role: 'admin' },
    { user: mockUsers.patient(), role: 'admin' },
    { user: mockUsers.clinic(), role: 'admin' },
    { user: mockUsers.platform(), role: undefined },
    { user: mockUsers.platform(), role: 'support' },
    { user: mockUsers.platform(), role: 'content-manager' },
  ])('rejects $user with current role $role before scanning any ratings', async ({ user, role }) => {
    const { payload, req } = request({ mode: 'apply', collection: 'clinics' }, user)
    payload.findByID.mockResolvedValue({ role })
    const response = await reconcileRatings(req)
    expect(response.status).toBe(403)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })
})

describe('rating reconciliation transaction boundary', () => {
  it.each([{ skipHooks: true }, { disableRevalidate: true }, { transactionID: 'outer' }])(
    'rejects unsafe context %j before writing',
    async (context) => {
      const { payload, req, db } = request({ mode: 'apply', collection: 'clinics' })
      if ('transactionID' in context) req.transactionID = context.transactionID
      else Object.assign(req.context, context)
      expect((await reconcileRatings(req)).status).toBe(409)
      expect(db.beginTransaction).not.toHaveBeenCalled()
      expect(payload.update).not.toHaveBeenCalled()
    },
  )

  it('checks the live administrator role inside the transaction', async () => {
    const { payload, req } = request({ collection: 'clinics' })
    payload.findByID.mockResolvedValueOnce({ role: 'admin' }).mockResolvedValueOnce({ role: 'support' })
    expect((await reconcileRatings(req)).status).toBe(403)
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
  })
})

describe('rating reconciliation batches', () => {
  it('previews stale and missing ratings without changing targets or cache state', async () => {
    const { payload, req } = request({ collection: 'clinics', afterId: 5, batchSize: 2 })
    payload.find.mockImplementation(async ({ collection }) => {
      if (collection === 'clinics')
        return { docs: [{ id: 8, averageRating: null }, { id: 12, averageRating: 4 }, { id: 20 }] }
      if (collection === 'reviews')
        return {
          docs: [
            { id: 41, clinic: 8, starRating: 4.5 },
            { id: 42, clinic: 8, starRating: 3 },
          ],
        }
      throw new Error('Unexpected collection')
    })
    const response = await reconcileRatings(req)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      mode: 'dry-run',
      collection: 'clinics',
      checked: 2,
      written: 0,
      nextAfterId: 12,
      differences: [
        { id: 8, before: null, after: 3.75 },
        { id: 12, before: 4, after: null },
      ],
    })
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'clinics', sort: 'id', where: { id: { greater_than: 5 } }, limit: 3, req }),
    )
    expect(payload.update).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.delete).not.toHaveBeenCalled()
  })

  it('only writes differences and refreshes both public profiles and each shared cache tag once after commit', async () => {
    const { payload, req, db } = request({ collection: 'clinics', mode: 'apply' })
    payload.find.mockImplementation(async ({ collection }) => {
      if (collection === 'payload-kv') return { docs: [] }
      if (collection === 'clinicNotificationControls') return { docs: [{ id: 5 }] }
      if (collection === 'clinics')
        return {
          docs: [
            { id: 8, averageRating: null },
            { id: 12, averageRating: 4 },
            { id: 20, averageRating: 2 },
          ],
        }
      if (collection === 'reviews')
        return {
          docs: [
            { id: 41, clinic: 8, starRating: 4.5 },
            { id: 42, clinic: 20, starRating: 2 },
          ],
        }
      throw new Error('Unexpected collection')
    })
    payload.update.mockImplementation(async ({ id, data }) => ({ id, ...data, status: 'approved', slug: 'test-' + id }))
    payload.create.mockImplementation(async ({ data }) => ({ id: 14, ...data }))
    const response = await reconcileRatings(req)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ written: 2, checked: 3, nextAfterId: null })
    const changes = payload.update.mock.calls.map(([args]) => args).filter(({ collection }) => collection === 'clinics')
    expect(changes).toEqual([
      expect.objectContaining({
        id: 8,
        req,
        data: { averageRating: 4.5 },
        context: expect.objectContaining({ skipHooks: true }),
      }),
      expect.objectContaining({
        id: 12,
        req,
        data: { averageRating: null },
        context: expect.objectContaining({ skipHooks: true }),
      }),
    ])
    const tags = vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)
    expect(tags).toEqual(
      expect.arrayContaining([
        'surface:listing-comparison',
        'surface:sitemap:pages',
        'surface:clinic-detail:8',
        'surface:clinic-detail:12',
      ]),
    )
    expect(new Set(tags).size).toBe(tags.length)
    expect(revalidatePath).toHaveBeenCalledWith('/clinics/test-8')
    expect(revalidatePath).toHaveBeenCalledWith('/en/clinics/test-12')
    expect(db.commitTransaction).toHaveBeenCalledBefore(vi.mocked(revalidateTag))
  })
})

describe('rating reconciliation recovery', () => {
  it('preserves the input checkpoint after the third concurrent conflict', async () => {
    const { payload, req, db } = request({ collection: 'treatments', mode: 'apply', batchSize: 1, afterId: 7 })
    payload.find.mockImplementation(async ({ collection }) => {
      if (collection === 'payload-kv') return { docs: [] }
      if (collection === 'clinicNotificationControls') return { docs: [{ id: 5 }] }
      if (collection === 'treatments') return { docs: [{ id: 8, averageRating: null }] }
      if (collection === 'reviews') return { docs: [{ id: 41, starRating: 4.25 }] }
      throw new Error('Unexpected collection')
    })
    payload.update.mockRejectedValue(Object.assign(new Error('concurrent review'), { code: '40001' }))
    const response = await reconcileRatings(req)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ checkpoint: { collection: 'treatments', afterId: 7, batchSize: 1 } })
    expect(db.rollbackTransaction).toHaveBeenCalledTimes(3)
    expect(db.commitTransaction).not.toHaveBeenCalled()
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalledWith(expect.objectContaining({ collection: 'treatments' }))
  })

  it('restarts from fresh public data when a review commits during the scan', async () => {
    const { payload, req, db } = request({ collection: 'treatments', mode: 'apply' })
    db.beginTransaction.mockResolvedValueOnce('attempt').mockResolvedValue('retry')
    payload.find.mockImplementation(async ({ collection }) => {
      if (collection === 'payload-kv') return { docs: [] }
      if (collection === 'clinicNotificationControls') return { docs: [{ id: 5 }] }
      if (collection === 'treatments') return { docs: [{ id: 8, averageRating: null }] }
      if (collection === 'reviews')
        return { docs: [{ id: 41, starRating: req.transactionID === 'attempt' ? 1 : 4.25 }] }
      throw new Error('Unexpected collection')
    })
    payload.update.mockImplementation(async ({ collection, id, data }) => {
      if (collection === 'clinicNotificationControls' && req.transactionID === 'attempt') {
        throw Object.assign(new Error('concurrent review'), { code: '40001' })
      }
      return { id, ...data }
    })
    payload.create.mockImplementation(async ({ data }) => ({ id: 14, ...data }))
    const response = await reconcileRatings(req)
    expect(response.status).toBe(200)
    expect(db.rollbackTransaction).toHaveBeenCalledWith('attempt')
    expect(db.commitTransaction.mock.calls).toEqual([['retry']])
    expect(
      payload.update.mock.calls.map(([args]) => args).filter(({ collection }) => collection === 'treatments'),
    ).toEqual([expect.objectContaining({ id: 8, data: { averageRating: 4.25 }, req })])
    expect(revalidateTag).toHaveBeenCalledWith('surface:listing-comparison', { expire: 0 })
  })
})

describe('rating refresh recovery', () => {
  it('leaves a committed correction pending after a cache failure and retries only the refresh', async () => {
    const input = { mode: 'apply', collection: 'doctors', afterId: 7 }
    const { payload, req } = request(input)
    let pending: unknown
    let stored = 1
    payload.find.mockImplementation(async ({ collection }) => {
      if (collection === 'payload-kv') return { docs: pending ? [pending] : [] }
      if (collection === 'clinicNotificationControls') return { docs: [{ id: 5 }] }
      if (collection === 'doctors')
        return {
          docs: [
            { id: 8, averageRating: stored },
            { id: 9, averageRating: stored },
          ],
        }
      if (collection === 'clinics') return { docs: [{ id: 41, slug: 'fixture', status: 'approved' }] }
      if (collection === 'reviews')
        return {
          docs: [
            { id: 42, doctor: 8, starRating: 3.75 },
            { id: 43, doctor: 9, starRating: 3.75 },
          ],
        }
      throw new Error('Unexpected collection')
    })
    payload.update.mockImplementation(async ({ collection, id, data }) => {
      if (collection === 'doctors') stored = data.averageRating
      return { id, clinic: 41, ...data }
    })
    payload.create.mockImplementation(async ({ data }) => {
      pending = { id: 72, ...data }
      return pending
    })
    vi.mocked(revalidateTag).mockImplementationOnce(() => {
      throw new Error('cache failure')
    })
    const failure = await reconcileRatings(req)
    expect(failure.status).toBe(503)
    expect(await failure.json()).toMatchObject({ checkpoint: { collection: 'doctors', afterId: 7 } })
    expect(payload.delete).not.toHaveBeenCalled()
    expect(payload.find.mock.calls.map(([args]) => args).filter(({ collection }) => collection === 'clinics')).toEqual([
      expect.objectContaining({ where: { id: { in: [41] }, status: { equals: 'approved' } }, limit: 1, req }),
    ])
    vi.clearAllMocks()
    Object.assign(req, { body: new Response(JSON.stringify(input)).body })
    const replay = await reconcileRatings(req)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({ checked: 2, written: 0, differences: [] })
    expect(revalidatePath).toHaveBeenCalledWith('/en/clinics/fixture')
    expect(revalidateTag).toHaveBeenCalledWith('surface:clinic-detail:41', { expire: 0 })
    expect(payload.delete).toHaveBeenCalledWith(expect.objectContaining({ collection: 'payload-kv', id: 72, req }))
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('never invalidates an unconfirmed correction or advances the checkpoint when commit fails', async () => {
    const { payload, req, db } = request({ mode: 'apply', collection: 'treatments', afterId: 7 })
    payload.find.mockImplementation(async ({ collection }) => {
      if (collection === 'payload-kv') return { docs: [] }
      if (collection === 'clinicNotificationControls') return { docs: [{ id: 5 }] }
      if (collection === 'treatments') return { docs: [{ id: 8, averageRating: 4.5 }] }
      return { docs: [] }
    })
    payload.update.mockResolvedValue({ id: 8, averageRating: null })
    payload.create.mockImplementation(async ({ data }) => ({ id: 72, ...data }))
    db.commitTransaction.mockRejectedValue(new Error('uncertain commit'))
    const response = await reconcileRatings(req)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ checkpoint: { collection: 'treatments', afterId: 7 } })
    expect(db.commitTransaction).toHaveBeenCalledOnce()
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(payload.delete).not.toHaveBeenCalled()
  })
})
