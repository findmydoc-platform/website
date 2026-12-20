import { afterEach, expect, it, vi } from 'vitest'

import { submitClinicReview } from '@/features/clinicDetail/reviewSubmission'

const fields = { doctorId: 2, treatmentId: 3, rating: 4, comment: 'My experience', allowName: false }
const pendingReceipt = { doc: { id: 8, status: 'pending' } }

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([
  { body: pendingReceipt, expected: 'pending' },
  { body: { doc: { id: '8', status: 'pending' } }, expected: 'failed' },
  { body: { doc: { id: 8, status: 'approved' } }, expected: 'failed' },
  { body: { doc: null }, expected: 'failed' },
  { body: null, expected: 'failed' },
])('returns $expected for a review creation response with body $body', async ({ body, expected }) => {
  vi.stubGlobal('fetch', async () => Response.json(body, { status: 201 }))

  await expect(submitClinicReview(1, fields)).resolves.toBe(expected)
})

it('does not confirm a pending review when its ID overflows during JSON parsing', async () => {
  vi.stubGlobal('fetch', async () => new Response('{"doc":{"id":1e309,"status":"pending"}}', { status: 201 }))

  await expect(submitClinicReview(1, fields)).resolves.toBe('failed')
})

it('returns failed for HTTP 500 even when the body confirms a pending review', async () => {
  vi.stubGlobal('fetch', async () => Response.json(pendingReceipt, { status: 500 }))

  await expect(submitClinicReview(1, fields)).resolves.toBe('failed')
})

it.each([
  [401, 'reauthenticate'],
  [403, 'reauthenticate'],
  [400, 'invalid'],
  [409, 'invalid'],
  [422, 'invalid'],
  [500, 'failed'],
])('maps HTTP %i to %s for a rejected review submission', async (status, expected) => {
  vi.stubGlobal('fetch', async () => new Response(null, { status }))

  await expect(submitClinicReview(1, fields)).resolves.toBe(expected)
})
