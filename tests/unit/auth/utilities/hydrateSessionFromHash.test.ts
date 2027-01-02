import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  captureSupabaseAuthHashFromUrl,
  hydrateSessionFromHash,
  InvitationVerificationUnavailable,
} from '@/auth/utilities/hydrateSessionFromHash'
import { syntheticSessionClaims } from '../../../fixtures/supabaseSession'

const authorize = async () => 'verified'

function createSupabaseMock(method = 'invite') {
  return {
    auth: {
      getClaims: vi.fn().mockResolvedValue(syntheticSessionClaims('account', method)),
      setSession: vi
        .fn()
        .mockResolvedValue({ data: { session: { access_token: 'access123', user: { id: 'account' } } }, error: null }),
    },
  } as unknown as SupabaseClient
}

describe('hydrateSessionFromHash', () => {
  const originalWindow = global.window
  const originalDocument = global.document

  beforeEach(() => {
    global.window = {
      location: {
        hash: '',
        pathname: '/auth/invite/complete',
        search: '',
      },
      history: {
        replaceState: vi.fn(),
      },
    } as unknown as Window & typeof globalThis

    global.document = { title: 'Test' } as Document
  })

  afterEach(() => {
    global.window = originalWindow
    global.document = originalDocument
    vi.restoreAllMocks()
  })

  it('does nothing when there is no hash', async () => {
    const supabase = createSupabaseMock()

    await hydrateSessionFromHash(supabase, authorize)

    expect(supabase.auth.setSession).not.toHaveBeenCalled()
  })

  it('takes the invitation binding from the callback once and scrubs it before telemetry', async () => {
    const supabase = createSupabaseMock()
    const binding = 'f'.repeat(64)
    global.window.location.hash = '#invitation=' + binding
    expect(captureSupabaseAuthHashFromUrl()).toBe(true)
    global.window.location.hash = ''
    expect(await hydrateSessionFromHash(supabase, authorize)).toBe(binding)
    expect(await hydrateSessionFromHash(supabase, authorize)).toBeUndefined()
    expect(supabase.auth.setSession).not.toHaveBeenCalled()
  })

  it('clears the URL and refuses OAuth tokens disguised as an invitation before setting a session', async () => {
    const supabase = createSupabaseMock('oauth')
    global.window.location.hash = '#access_token=oauth&refresh_token=refresh&type=invite'
    await expect(hydrateSessionFromHash(supabase, authorize)).rejects.toThrow()
    expect(supabase.auth.setSession).not.toHaveBeenCalled()
    expect(global.window.history.replaceState).toHaveBeenCalledWith({}, 'Test', '/auth/invite/complete')
  })

  it('does not fall back to an old session if a valid link cannot be installed', async () => {
    const supabase = createSupabaseMock()
    vi.mocked(supabase.auth.setSession).mockResolvedValueOnce({
      data: { session: null, user: null },
      error: null,
    })
    global.window.location.hash = '#access_token=invite&refresh_token=refresh'
    await expect(hydrateSessionFromHash(supabase, authorize)).rejects.toMatchObject({ name: 'Error' })
  })

  it.each([
    ['wrong-account', 'invite', false],
    ['account', 'replaced', false],
    ['account', 'invite', true],
  ] as const)('rejects a failed or mismatched installation (%s, %s, %s)', async (id, token, failed) => {
    const supabase = createSupabaseMock()
    const install = vi.fn().mockResolvedValue({
      data: { session: { access_token: token, user: { id } } },
      error: failed ? { status: 401 } : null,
    })
    supabase.auth.setSession = install
    global.window.location.hash = '#access_token=invite&refresh_token=refresh'
    await expect(hydrateSessionFromHash(supabase, authorize)).rejects.toThrow()
    expect(install).toHaveBeenCalledOnce()
  })

  it.each(['invalid', 'unavailable', 'disconnected'])(
    'does not replace a session if invitation authorization is %s',
    async (status) => {
      const supabase = createSupabaseMock()
      global.window.location.hash = '#access_token=access123&refresh_token=offline&type=invite'
      const verify = vi.fn(async () => {
        if (status === 'disconnected') throw new Error('offline')
        return status
      })
      const result = hydrateSessionFromHash(supabase, verify)
      if (status === 'invalid') await expect(result).rejects.not.toBeInstanceOf(InvitationVerificationUnavailable)
      else await expect(result).rejects.toBeInstanceOf(InvitationVerificationUnavailable)
      expect(verify).toHaveBeenCalledWith({ token: 'access123', binding: expect.stringMatching(/^[a-f0-9]{64}$/) })
      expect(supabase.auth.setSession).not.toHaveBeenCalled()
    },
  )

  it('sets session when access and refresh tokens exist in hash', async () => {
    const supabase = createSupabaseMock()

    global.window.location.hash = '#access_token=access123&refresh_token=refresh456'

    await hydrateSessionFromHash(supabase, authorize)

    expect(supabase.auth.setSession).toHaveBeenCalledWith({
      access_token: 'access123',
      refresh_token: 'refresh456',
    })
    expect(global.window.history.replaceState).toHaveBeenCalledWith({}, 'Test', '/auth/invite/complete')

    const cleanupCallOrder = vi.mocked(global.window.history.replaceState).mock.invocationCallOrder[0]
    const setSessionCallOrder = vi.mocked(supabase.auth.setSession).mock.invocationCallOrder[0]
    expect(cleanupCallOrder).toEqual(expect.any(Number))
    expect(setSessionCallOrder).toEqual(expect.any(Number))
    expect(cleanupCallOrder!).toBeLessThan(setSessionCallOrder!)
  })

  it('clears token hashes before surfacing setSession errors', async () => {
    const supabase = createSupabaseMock()
    vi.mocked(supabase.auth.setSession).mockRejectedValueOnce(new Error('invalid session'))

    global.window.location.hash = '#access_token=access123&refresh_token=refresh456'

    await expect(hydrateSessionFromHash(supabase, authorize)).rejects.toThrow('invalid session')

    expect(global.window.history.replaceState).toHaveBeenCalledWith({}, 'Test', '/auth/invite/complete')

    const cleanupCallOrder = vi.mocked(global.window.history.replaceState).mock.invocationCallOrder[0]
    const setSessionCallOrder = vi.mocked(supabase.auth.setSession).mock.invocationCallOrder[0]
    expect(cleanupCallOrder).toEqual(expect.any(Number))
    expect(setSessionCallOrder).toEqual(expect.any(Number))
    expect(cleanupCallOrder!).toBeLessThan(setSessionCallOrder!)
  })

  it('hydrates the session from a hash captured before telemetry can initialize', async () => {
    const supabase = createSupabaseMock()

    global.window.location.hash = '#access_token=access123&refresh_token=refresh456'

    expect(captureSupabaseAuthHashFromUrl()).toBe(true)
    expect(global.window.history.replaceState).toHaveBeenCalledWith({}, 'Test', '/auth/invite/complete')

    global.window.location.hash = ''

    await hydrateSessionFromHash(supabase, authorize)

    expect(supabase.auth.setSession).toHaveBeenCalledWith({
      access_token: 'access123',
      refresh_token: 'refresh456',
    })
  })

  it.each([
    '#invitation=bad',
    '#invitation=' + 'f'.repeat(64) + '&access_token=access123&refresh_token=refresh',
    '#invitation=' + 'f'.repeat(64) + '&invitation=' + 'a'.repeat(64),
    '#access_token=access123',
    '#access_token=&refresh_token=refresh',
    '#access_token=access123&refresh_token=',
    '#access_token=access123&refresh_token=refresh&error_code=expired',
    '#access_token=access123&refresh_token=refresh&error_description=expired',
    '#access_token=access123&access_token=other&refresh_token=refresh',
    '#access_token=access123&refresh_token=refresh&refresh_token=other',
    '#access_token=access123&refresh_token=refresh&error=expired',
  ])('does not use an existing session for an ambiguous or incomplete fragment (%s)', async (hash) => {
    const supabase = createSupabaseMock()

    global.window.location.hash = hash

    await expect(hydrateSessionFromHash(supabase, authorize)).rejects.toThrow()

    expect(supabase.auth.setSession).not.toHaveBeenCalled()
    expect(global.window.history.replaceState).toHaveBeenCalledWith({}, 'Test', '/auth/invite/complete')
  })

  it('clears Supabase error hashes without setting a session', async () => {
    const supabase = createSupabaseMock()

    global.window.location.hash =
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'

    await expect(hydrateSessionFromHash(supabase, authorize)).rejects.toThrow()

    expect(supabase.auth.setSession).not.toHaveBeenCalled()
    expect(global.window.history.replaceState).toHaveBeenCalledWith({}, 'Test', '/auth/invite/complete')
  })

  it('preserves non-auth hashes', async () => {
    const supabase = createSupabaseMock()

    global.window.location.hash = '#clinic-directory'

    await hydrateSessionFromHash(supabase, authorize)

    expect(supabase.auth.setSession).not.toHaveBeenCalled()
    expect(global.window.history.replaceState).not.toHaveBeenCalled()
  })
})
