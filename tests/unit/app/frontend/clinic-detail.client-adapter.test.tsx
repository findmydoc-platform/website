// @vitest-environment jsdom
import { locks } from 'node:worker_threads'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { ClinicContactRequestPayload } from '@/features/clinicDetail/contracts'
import { ClinicContactRequestError } from '@/features/clinicDetail/contracts'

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

afterEach(() => {
  global.fetch = originalFetch
  vi.clearAllMocks()
})

describe('ClinicDetailClientAdapter', () => {
  it.each([
    [
      false,
      '/api/patient/inquiry-preparations',
      { status: 'saved-not-sent', reference: '42', expiresAt: '2026-11-14T12:00:00.000Z' },
    ],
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
      id: authenticated ? '43' : '42',
      ...(!authenticated ? { preparation: { reference: '42', expiresAt: '2026-11-14T12:00:00.000Z' } } : {}),
    })
    expect(fetchMock).toHaveBeenCalledWith(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestPayload),
    })
  })

  it('marks an expired patient session for reauthentication', async () => {
    global.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: 'INQUIRY_UNAUTHORIZED' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const result = submitClinicContactRequest(requestPayload, true)

    await expect(result).rejects.toMatchObject({
      reason: 'sessionExpired',
      requiresReauthentication: true,
    } satisfies Partial<ClinicContactRequestError>)
  })

  it('reports a failed private save without asking a guest to renew a patient session', async () => {
    global.fetch = vi.fn(async () => new Response(null, { status: 401 }))

    await expect(submitClinicContactRequest(requestPayload, false)).rejects.toMatchObject({
      reason: 'failed',
      requiresReauthentication: false,
    })
  })

  it('identifies an unavailable doctor through the API error field without forcing reauthentication', async () => {
    global.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: 'INQUIRY_INVALID_INPUT', field: 'doctor' } }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const result = submitClinicContactRequest(requestPayload, false)

    await expect(result).rejects.toMatchObject({
      reason: 'doctorUnavailable',
      requiresReauthentication: false,
    } satisfies Partial<ClinicContactRequestError>)
  })

  it('rejects a successful response that cannot identify the created request', async () => {
    global.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const result = submitClinicContactRequest(requestPayload, false)

    await expect(result).rejects.toMatchObject({
      reason: 'unconfirmedSave',
      requiresReauthentication: false,
    } satisfies Partial<ClinicContactRequestError>)
  })
})
