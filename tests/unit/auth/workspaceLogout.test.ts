import { randomUUID } from 'node:crypto'
import type { Payload } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { logoutWorkspace } from '@/auth/workspace/signOut'

const api = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getClaims: vi.fn(), signOut: vi.fn() },
  revokeSession: vi.fn(),
  clearLocalAuthSession: vi.fn(),
}))
vi.mock('@/auth/utilities/supaBaseServer', () => ({
  createClient: async () => ({ auth: api.auth }),
  clearLocalAuthSession: api.clearLocalAuthSession,
}))
vi.mock('@/auth/workspace/approvals', () => ({ revokeSession: api.revokeSession }))

const payload = {} as Payload
const loadPayload = vi.fn(async () => payload)
const session = { access_token: randomUUID() }
const subject = randomUUID()
const sessionId = randomUUID()
const claims = (method: string) => ({
  sub: subject,
  session_id: sessionId,
  aud: 'authenticated',
  role: 'authenticated',
  amr: [{ method, timestamp: 1000 }],
})

describe('Workspace logout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.auth.getSession.mockResolvedValue({ data: { session }, error: null })
    api.auth.getClaims.mockResolvedValue({ data: { claims: claims('oauth') }, error: null })
    api.auth.signOut.mockResolvedValue({ error: null })
  })

  it('revokes only the verified session before releasing its local cookies', async () => {
    await expect(logoutWorkspace(loadPayload)).resolves.toBe(true)
    expect(api.auth.getClaims).toHaveBeenCalledExactlyOnceWith(session.access_token)
    expect(api.revokeSession).toHaveBeenCalledExactlyOnceWith(payload, {
      status: 'verified',
      subject,
      sessionId,
      oauth: true,
    })
    expect(api.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' })
    expect(api.revokeSession).toHaveBeenCalledBefore(api.auth.signOut)
    expect(api.clearLocalAuthSession).toHaveBeenCalledOnce()
    expect(api.auth.signOut).toHaveBeenCalledBefore(api.clearLocalAuthSession)
  })

  it('leaves password sessions and missing sessions to the regular logout path', async () => {
    api.auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null })
    await expect(logoutWorkspace(loadPayload)).resolves.toBe(false)
    expect(api.auth.getClaims).not.toHaveBeenCalled()
    api.auth.getClaims.mockResolvedValueOnce({ data: { claims: claims('password') }, error: null })
    await expect(logoutWorkspace(loadPayload)).resolves.toBe(false)
    expect(loadPayload).not.toHaveBeenCalled()
    expect(api.revokeSession).not.toHaveBeenCalled()
    expect(api.auth.signOut).not.toHaveBeenCalled()
  })

  it('keeps the session for retry if the owner cannot be verified or the grant cannot be revoked', async () => {
    api.auth.getSession.mockResolvedValueOnce({ data: { session }, error: { status: 503 } })
    await expect(logoutWorkspace(loadPayload)).rejects.toThrow()
    api.auth.getClaims.mockResolvedValueOnce({ data: { claims: claims('oauth') }, error: { status: 401 } })
    await expect(logoutWorkspace(loadPayload)).rejects.toThrow('Unable to verify current session')
    expect(loadPayload).not.toHaveBeenCalled()
    expect(api.revokeSession).not.toHaveBeenCalled()
    api.revokeSession.mockRejectedValueOnce(new Error('Storage unavailable'))
    await expect(logoutWorkspace(loadPayload)).rejects.toThrow()
    expect(api.auth.signOut).not.toHaveBeenCalled()
    expect(api.clearLocalAuthSession).not.toHaveBeenCalled()
  })

  it('reports an unconfirmed sign-out and clears cookies when Auth returns an error after revocation', async () => {
    api.auth.signOut.mockResolvedValueOnce({ error: { status: 503 } })
    await expect(logoutWorkspace(loadPayload)).rejects.toThrow('Unable to confirm sign-out')
    expect(api.revokeSession).toHaveBeenCalledBefore(api.auth.signOut)
    expect(api.clearLocalAuthSession).toHaveBeenCalledOnce()
  })

  it('clears local cookies even if Auth fails after revocation', async () => {
    api.auth.signOut.mockRejectedValueOnce(new Error('Auth unavailable'))
    await expect(logoutWorkspace(loadPayload)).rejects.toThrow()
    expect(api.revokeSession).toHaveBeenCalledOnce()
    expect(api.clearLocalAuthSession).toHaveBeenCalledOnce()
  })
})
