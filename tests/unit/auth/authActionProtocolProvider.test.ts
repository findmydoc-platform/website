import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  authenticateSupabasePassword,
  updateSupabasePassword,
  verifySupabaseUser,
} from '@/auth/utilities/supabasePassword'

const subject = randomUUID()
const token = 'offline-session'
const password = 'offline-password'
const fetchBoundary = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth.example.invalid')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'offline-public-key')
  vi.stubGlobal('fetch', fetchBoundary)
  fetchBoundary.mockReset()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('auth-action ordinary Supabase boundary', () => {
  it('authenticates a fresh password once without storing or returning refresh-token material', async () => {
    fetchBoundary.mockResolvedValueOnce(
      Response.json({ access_token: token, refresh_token: 'offline-refresh', user: { id: subject } }),
    )
    expect(await authenticateSupabasePassword('synthetic@example.invalid', password)).toEqual({
      accessToken: token,
      subject,
    })
    expect(fetchBoundary).toHaveBeenCalledOnce()
    const [url, init] = fetchBoundary.mock.calls[0]!
    expect(String(url)).toBe('https://auth.example.invalid/auth/v1/token?grant_type=password')
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ email: 'synthetic@example.invalid', password }))
    expect(new Headers(init?.headers).get('apikey')).toBe('offline-public-key')
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it.each(['rejected', 'malformed', 'lost'] as const)(
    'fails closed without retrying %s password authentication',
    async (condition) => {
      if (condition === 'lost') fetchBoundary.mockRejectedValueOnce(new Error('Synthetic connection loss.'))
      else
        fetchBoundary.mockResolvedValueOnce(
          condition === 'rejected'
            ? Response.json({ message: password }, { status: 400 })
            : Response.json({ access_token: token }),
        )
      await expect(authenticateSupabasePassword('synthetic@example.invalid', password)).rejects.toThrow()
      expect(fetchBoundary).toHaveBeenCalledOnce()
    },
  )
  it('verifies current server authority using the supplied session and no stored client session', async () => {
    fetchBoundary.mockResolvedValueOnce(
      Response.json({ id: subject, email: 'synthetic@example.invalid', app_metadata: { user_type: 'clinic' } }),
    )
    expect(await verifySupabaseUser(token)).toMatchObject({ id: subject, app_metadata: { user_type: 'clinic' } })
    expect(fetchBoundary).toHaveBeenCalledOnce()
    const [url, init] = fetchBoundary.mock.calls[0]!
    expect(String(url)).toBe('https://auth.example.invalid/auth/v1/user')
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('observes one ordinary authenticated password PUT, without an Admin endpoint or retry', async () => {
    fetchBoundary.mockResolvedValueOnce(Response.json({ id: subject }))
    expect(await updateSupabasePassword(token, password)).toMatchObject({
      data: { user: { id: subject } },
      error: null,
    })
    expect(fetchBoundary).toHaveBeenCalledOnce()
    const [url, init] = fetchBoundary.mock.calls[0]!
    expect(String(url)).toBe('https://auth.example.invalid/auth/v1/user')
    expect(init?.method).toBe('PUT')
    expect(init?.redirect).toBe('error')
    expect(new Headers(init?.headers).get('X-Supabase-Api-Version')).toBe('2024-01-01')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`)
    expect(new Headers(init?.headers).get('apikey')).toBe('offline-public-key')
    expect(init?.body).toBe(JSON.stringify({ password }))
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('returns only the verified identity after a password update', async () => {
    fetchBoundary.mockResolvedValueOnce(
      Response.json({ id: subject, email: 'synthetic@example.invalid', app_metadata: { user_type: 'clinic' } }),
    )
    expect(await updateSupabasePassword(token, password)).toStrictEqual({
      data: { user: { id: subject } },
      error: null,
    })
  })

  it('reduces provider rejection to a closed status/code without retaining its sensitive detail', async () => {
    fetchBoundary.mockResolvedValueOnce(
      Response.json(
        { error_code: 'weak_password', message: password, email: 'synthetic@example.invalid' },
        { status: 422 },
      ),
    )
    expect(await updateSupabasePassword(token, password)).toEqual({
      data: { user: null },
      error: { status: 422, code: 'weak_password' },
    })
  })

  it.each([
    [{ code: 422, error_code: 'weak_password' }, null, 'weak_password'],
    [{ code: 422, error_code: 'same_password' }, '2024-01-01', 'same_password'],
    [{ code: 'validation_failed', error_code: 'weak_password' }, '2024-01-01', 'validation_failed'],
    [{ code: 'weak_password', error_code: 'validation_failed' }, null, 'validation_failed'],
    [{ code: 'weak_password', error_code: 'validation_failed' }, '2023-12-31', 'validation_failed'],
    [{ code: 422, error_code: false }, null, undefined],
    [null, null, undefined],
  ] as const)('uses the password error format for %j with API version %s', async (body, version, expected) => {
    const headers = new Headers()
    if (version) headers.set('X-Supabase-Api-Version', version)
    fetchBoundary.mockResolvedValueOnce(Response.json(body, { status: 422, headers }))
    expect(await updateSupabasePassword(token, password)).toStrictEqual({
      data: { user: null },
      error: { status: 422, code: expected },
    })
  })

  it('does not retry a lost password response or manufacture a success from a malformed response', async () => {
    fetchBoundary.mockRejectedValueOnce(new Error('Synthetic connection loss.'))
    await expect(updateSupabasePassword(token, password)).rejects.toThrow()
    expect(fetchBoundary).toHaveBeenCalledOnce()
    fetchBoundary.mockResolvedValueOnce(Response.json({ success: true }))
    await expect(updateSupabasePassword(token, password)).rejects.toThrow('Supabase Auth unavailable.')
    expect(fetchBoundary).toHaveBeenCalledTimes(2)
  })

  it('rejects invalid current sessions and distinguishes infrastructure failure internally', async () => {
    fetchBoundary.mockResolvedValueOnce(Response.json({ code: 'bad_jwt' }, { status: 401 }))
    expect(await verifySupabaseUser(token)).toBeNull()
    fetchBoundary.mockResolvedValueOnce(Response.json({ code: 'unexpected_failure' }, { status: 500 }))
    await expect(verifySupabaseUser(token)).rejects.toThrow('Supabase Auth unavailable.')
  })
})
