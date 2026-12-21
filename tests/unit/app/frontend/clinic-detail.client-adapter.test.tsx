import { locks } from 'node:worker_threads'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { ClinicContactRequestFailure, ClinicContactRequestPayload } from '@/features/clinicDetail/contracts'

import { submitClinicContactRequest } from '@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client'

const originalFetch = global.fetch

beforeAll(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: locks }))
afterAll(() => Reflect.deleteProperty(navigator, 'locks'))

const requestPayload: ClinicContactRequestPayload = {
  clinicId: '42',
  doctorId: '7',
  idempotencyKey: 'request-key',
  message: 'Please contact me.',
  consent: true,
}

const guestPreparation = {
  reference: 'd2a4b456-80eb-4f3d-a6bf-6c8fe8106b9a',
  expiresAt: '2027-01-14T12:00:00.000Z',
}

afterEach(() => {
  global.fetch = originalFetch
  vi.clearAllMocks()
})

describe('ClinicDetailClientAdapter', () => {
  it.each([
    [false, '/api/patient/inquiry-preparations', { status: 'saved-not-sent', ...guestPreparation }],
    [true, '/api/patient/inquiries', { inquiry: { id: 43 } }],
  ])('submits through the route-owned endpoint for authenticated=%s', async (authenticated, endpoint, responseBody) => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(responseBody), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )
    global.fetch = fetchMock

    await expect(submitClinicContactRequest(requestPayload, authenticated)).resolves.toEqual({
      id: authenticated ? '43' : guestPreparation.reference,
      ...(!authenticated ? { preparation: guestPreparation } : {}),
    })
    expect(fetchMock).toHaveBeenCalledWith(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestPayload),
    })
  })

  it('accepts a submitted inquiry with a direct string ID', async () => {
    global.fetch = vi.fn(async () => Response.json({ id: 'inquiry-43', status: 'submitted' }, { status: 201 }))

    await expect(submitClinicContactRequest(requestPayload, true)).resolves.toEqual({ id: 'inquiry-43' })
  })

  it.each([
    [true, 401, null, 'sessionExpired'],
    [true, 403, { error: { code: 'INQUIRY_ACCESS_DENIED' } }, 'sessionExpired'],
    [true, 403, { error: { code: 'INQUIRY_UNAUTHORIZED' } }, 'sessionExpired'],
    [false, 401, null, 'failed'],
    [true, 400, { error: { code: 'INQUIRY_INVALID_INPUT', field: 'doctor' } }, 'doctorUnavailable'],
    [false, 400, { error: 'Invalid input', field: 'treatment' }, 'treatmentUnavailable'],
    [true, 400, { error: { code: 'INQUIRY_INVALID_INPUT', field: 'pair' } }, 'pairUnavailable'],
    [false, 400, { field: 'pair' }, 'pairUnavailable'],
    [false, 422, { error: { field: 'doctor' } }, 'doctorUnavailable'],
    [true, 400, { error: { field: ['doctor'] } }, 'failed'],
  ] satisfies [boolean, number, unknown, ClinicContactRequestFailure][])(
    'maps authenticated=%s HTTP %i with %j to %s',
    async (authenticated, status, body, reason) => {
      global.fetch = vi.fn(async () =>
        body === null ? new Response(null, { status }) : Response.json(body, { status }),
      )

      await expect(submitClinicContactRequest(requestPayload, authenticated)).rejects.toMatchObject({ reason })
    },
  )

  it.each([
    { defect: 'blank ID', body: { inquiry: { id: '   ' } } },
    { defect: 'nonpositive ID', body: { inquiry: { id: 0 } } },
    { defect: 'fractional ID', body: { id: 1.5 } },
    { defect: 'malformed inquiry', body: { inquiry: null, id: 'other' } },
    { defect: 'pending outcome', body: { id: '42', status: 'outcome-unknown' } },
    {
      defect: 'guest preparation',
      body: { id: '42', status: 'saved-not-sent', ...guestPreparation },
    },
    { defect: 'null receipt', body: null },
  ])('leaves a send with a $defect unconfirmed without retrying it', async ({ body }) => {
    global.fetch = vi.fn(async () => Response.json(body, { status: 201 }))

    await expect(submitClinicContactRequest(requestPayload, true)).rejects.toMatchObject({
      reason: 'unconfirmedSend',
    })
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    [true, 'unconfirmedSend'],
    [false, 'unconfirmedSave'],
  ] as const)('leaves invalid JSON unconfirmed for authenticated=%s', async (authenticated, reason) => {
    global.fetch = vi.fn(async () => new Response('{', { status: 201 }))

    await expect(submitClinicContactRequest(requestPayload, authenticated)).rejects.toMatchObject({ reason })
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    { defect: 'missing reference', change: { reference: undefined } },
    { defect: 'blank reference', change: { reference: '  ' } },
    { defect: 'numeric reference', change: { reference: 42 } },
    { defect: 'non-UUID reference', change: { reference: '42' } },
    { defect: 'non-string expiration', change: { expiresAt: true } },
    { defect: 'malformed expiration', change: { expiresAt: 'not-a-date' } },
    { defect: 'nonexistent date', change: { expiresAt: '2026-02-31T12:00:00.000Z' } },
    { defect: 'pending outcome', change: { status: 'outcome-unknown' } },
  ])('leaves a guest save with a $defect unconfirmed without retrying it', async ({ change }) => {
    const body = { status: 'saved-not-sent', ...guestPreparation, ...change }
    global.fetch = vi.fn(async () => Response.json(body, { status: 201 }))

    await expect(submitClinicContactRequest(requestPayload, false)).rejects.toMatchObject({
      reason: 'unconfirmedSave',
    })
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })
})
