import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { handleLogin } from '@/auth/utilities/loginHandler'
import type { LoginRequest } from '@/components/organisms/Auth/types/loginTypes'

const request: LoginRequest = {
  email: 'patient@example.test',
  password: randomUUID(),
  allowedUserTypes: ['patient'],
}
const patient = { id: 'patient-1', email: request.email, userType: 'patient' }
const signedIn = { success: true, redirectUrl: '/patient/inquiries', user: patient }
const platform = {
  success: true,
  redirectUrl: '/admin',
  user: { id: 'staff-1', email: 'staff@example.test', userType: 'platform' },
}
const denied = { error: 'Invalid login credentials' }

function reply(body: unknown, status: number) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status })))
}

describe('handleLogin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps the rejection key and accepts the corrected patient login without extra response data', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(denied, { status: 401 }))
      .mockResolvedValueOnce(
        Response.json({ ...signedIn, password: request.password, user: { ...patient, token: 'extra' } }),
      )
    vi.stubGlobal('fetch', fetch)

    await expect(handleLogin(request)).resolves.toEqual(denied)
    const retry = { ...request, password: randomUUID() }
    await expect(handleLogin(retry)).resolves.toEqual(signedIn)
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(retry),
      }),
    )
  })

  it.each([
    ['a transport error', () => Promise.reject(new TypeError('Fixture transport error'))],
    ['invalid JSON', () => Promise.resolve(new Response('Fixture invalid JSON'))],
  ] as const)('keeps the network error key without logging %s', async (_, fetch) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', fetch)

    await expect(handleLogin(request)).resolves.toEqual({
      error: 'Network error',
      message: expect.stringMatching(/\S/),
    })
    expect(log).not.toHaveBeenCalled()
  })

  it('accepts only the admin destination for a permitted platform login', async () => {
    const staffRequest: LoginRequest = { ...request, email: platform.user.email, allowedUserTypes: ['platform'] }
    reply({ ...platform, redirectUrl: '/patient/inquiries' }, 200)
    await expect(handleLogin(staffRequest)).resolves.toEqual({ error: 'Authentication failed' })

    reply(platform, 200)
    await expect(handleLogin(staffRequest)).resolves.toEqual(platform)
  })

  it('allows a platform login on a shared form but rejects it on a patient-only form', async () => {
    const staffRequest = { ...request, email: platform.user.email }
    reply(platform, 200)
    await expect(handleLogin(staffRequest)).resolves.toEqual({ error: 'Authentication failed' })

    reply(platform, 200)
    await expect(handleLogin({ ...staffRequest, allowedUserTypes: ['patient', 'platform'] })).resolves.toEqual(platform)
  })

  it.each([
    ['a pending response', 202, signedIn],
    ['an empty response', 200, null],
    ['an error body', 200, denied],
    ['a missing success flag', 200, { redirectUrl: '/patient/inquiries', user: patient }],
    ['an unconfirmed login', 200, { ...signedIn, success: 'true' }],
    ['a conflicting error', 200, { ...signedIn, ...denied }],
    ['a conflicting message', 200, { ...signedIn, message: 'Fixture issue' }],
    ['conflicting field details', 200, { ...signedIn, details: [] }],
    ['a missing user', 200, { ...signedIn, user: null }],
    ['a blank ID', 200, { ...signedIn, user: { ...patient, id: ' ' } }],
    ['a missing email', 200, { ...signedIn, user: { id: patient.id, userType: 'patient' } }],
    ['a clinic account', 200, { ...signedIn, user: { ...patient, userType: 'clinic' } }],
    ['a staff destination', 200, { ...signedIn, redirectUrl: '/admin' }],
    ['an external destination', 200, { ...signedIn, redirectUrl: 'https://other.example.test/' }],
    ['an altered destination', 200, { ...signedIn, redirectUrl: '/patient/inquiries?next=/admin' }],
  ] as const)('rejects %s instead of forwarding a patient redirect', async (_, status, body) => {
    reply(body, status)
    await expect(handleLogin(request)).resolves.toEqual({ error: 'Authentication failed' })
  })

  it.each([
    ['a success body', signedIn],
    ['a success flag', { ...denied, success: true }],
    ['a redirect', { ...denied, redirectUrl: '/admin' }],
    ['a signed-in user', { ...denied, user: patient }],
    ['a missing error key', { message: 'Fixture failure' }],
    ['a blank error', { error: ' ' }],
    ['a structured message', { ...denied, message: {} }],
    ['a blank message', { ...denied, message: ' ' }],
    ['non-list details', { ...denied, details: {} }],
    ['an incomplete detail', { ...denied, details: [{ field: 'email' }] }],
    ['a blank detail', { ...denied, details: [{ field: 'email', message: ' ' }] }],
    ['an unknown field', { ...denied, details: [{ field: 'username', message: 'Fixture issue' }] }],
    ['a partially valid list', { ...denied, details: [{ field: 'email', message: 'Fixture issue' }, null] }],
  ])('returns a usable failure for %s on a rejected request', async (_, body) => {
    reply(body, 401)

    await expect(handleLogin(request)).resolves.toEqual({ error: 'Authentication failed' })
  })

  it('keeps the localization key and usable field errors without echoing extra data', async () => {
    const details = [
      { field: 'email', message: 'Fixture email issue' },
      { field: 'password', message: 'Fixture password issue' },
    ]
    const message = 'Fixture sign-in issue'
    const withExtraData = details.map((detail) => ({ ...detail, value: 'extra' }))
    reply({ ...denied, message, password: request.password, details: withExtraData }, 401)

    await expect(handleLogin(request)).resolves.toEqual({ ...denied, message, details })
  })
})
