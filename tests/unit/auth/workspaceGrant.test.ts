import { randomUUID } from 'node:crypto'
import type { User } from '@supabase/supabase-js'
import type { Payload } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  approvedStaff,
  approveSession,
  challengeConsumed,
  consumeChallenge,
  revokeSession,
} from '@/auth/workspace/approvals'
import {
  bindWorkspacePrincipal,
  linkedGoogleIdentity,
  matchesPrincipalSession,
  workspaceApproval,
} from '@/auth/workspace/access'
import { workspaceConfiguration } from '@/auth/workspace/configuration'
import { approveHoldingStaff } from '@/auth/workspace/holding'
import { workspaceOrigin, workspaceProvider } from '../../fixtures/workspaceSignIn'

const records = vi.hoisted(() => new Map<string, { key: string; id: number; data: Record<string, unknown> }>())
const holding = vi.hoisted(() => ({ getPayload: vi.fn(), lookup: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/auth/utilities/userLookup', () => ({ findUserBySupabaseId: holding.lookup }))
vi.mock('payload', () => ({
  getPayload: holding.getPayload,
  createLocalReq: async (_: unknown, payload: Payload) => ({ payload }),
}))
vi.mock('@/auth/actions/protocol/storage', () => ({
  bindProtocolStorage: (_: unknown, namespace: string) => ({
    read: async (key: string) => {
      if (!key.startsWith(namespace)) throw new Error('Out of scope')
      return records.get(key)
    },
    append: async (key: string, data: Record<string, unknown>) => {
      if (!key.startsWith(namespace)) throw new Error('Out of scope')
      if (records.has(key)) throw new Error('Duplicate key')
      records.set(key, { key, data, id: records.size + 1 })
    },
    oldest: async (limit: number) =>
      Array.from(records.values())
        .filter((r) => r.key.startsWith(namespace))
        .slice(0, limit),
    remove: async (id: number) => {
      for (const [key, r] of records) if (r.id === id) records.delete(key)
    },
  }),
}))

const localHeaders = new Headers({ host: new URL(workspaceOrigin).host })
const subject = randomUUID()
const email = 'offline@findmydoc.eu'
const staff = { staffId: 12, role: 'admin' as const }
const payload = { secret: randomUUID() } as Payload
const sessionId = randomUUID()
let provider: Awaited<ReturnType<typeof workspaceProvider>>
function binding() {
  return {
    subject,
    sessionId,
    config: workspaceConfiguration(localHeaders)!,
    identity: { id: provider.googleId, email },
  }
}
function actualUser(): User {
  return { ...provider.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
}
beforeEach(async () => {
  vi.clearAllMocks()
  holding.getPayload.mockImplementation(async ({ config }) => {
    if (!config) throw new Error('Missing Payload configuration')
    return payload
  })
  records.clear()
  provider = await workspaceProvider(subject, email)
  provider.install()
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Private per-session Workspace grant', () => {
  it('isolates approvals, consumed challenges and logout across environments sharing a store and signing key', async () => {
    const initial = binding()
    const nonce = randomUUID()
    await consumeChallenge(payload, { nonce, expiresAt: Date.now() + 300000, retainUntil: Date.now() + 3300000 })
    await approveSession(payload, initial, staff, Date.now())
    const preview = await workspaceProvider(subject, email, 'preview')
    preview.install()
    const headers = new Headers({ host: new URL(preview.origin).host })
    const read = workspaceApproval(payload, headers)!
    expect(await read(actualUser(), sessionId)).toBeNull()
    expect(await challengeConsumed(payload, nonce)).toBe(false)
    await approveSession(payload, { ...initial, config: workspaceConfiguration(headers)! }, staff, Date.now())
    expect(await read(actualUser(), sessionId)).toMatchObject(staff)
    expect(
      await workspaceApproval(payload, new Headers({ host: 'branch.vercel.app' }))!(actualUser(), sessionId),
    ).toBeNull()
    await revokeSession(payload, initial)
    expect(await read(actualUser(), sessionId)).toBeNull()
    provider.install()
    expect(await approvedStaff(payload, initial)).toMatchObject(staff)
    expect(await challengeConsumed(payload, nonce)).toBe(true)
  })
  it('only serves an authentic approval for the original subject, Google identity, role, client and session', async () => {
    const initial = binding()
    const checkedAt = Date.now()
    const read = workspaceApproval(payload, localHeaders)!
    expect(await read(actualUser(), sessionId)).toBeNull()
    await approveSession(payload, initial, staff, checkedAt)
    const result = await read(actualUser(), sessionId)
    expect(result).toEqual({ ...staff, sessionId, expiresAt: checkedAt + 1800000 })
    const encoded = JSON.stringify(Array.from(records.values()))
    for (const value of [email, subject, sessionId, provider.googleId, payload.secret])
      expect(encoded).not.toContain(value)
    for (const other of [
      { ...initial, subject: randomUUID() },
      { ...initial, sessionId: randomUUID() },
      { ...initial, identity: { ...initial.identity, id: 'other' } },
      { ...initial, identity: { ...initial.identity, email: 'other@findmydoc.eu' } },
      { ...initial, config: { ...initial.config, clientId: 'other' } },
    ])
      expect(await approvedStaff(payload, other)).toBeNull()
    const entry = Array.from(records.values())[0]!
    const original = { ...entry.data }
    for (const change of [
      { staffId: 13 },
      { role: 'support' },
      { proof: 'a'.repeat(64) },
      { unexpected: true },
      { expiresAt: checkedAt + 500 },
    ]) {
      entry.data = { ...original, ...change }
      expect(await read(actualUser(), sessionId)).toBeNull()
    }
    entry.data = original
    expect(await read(actualUser(), sessionId)).toEqual(result)
    await revokeSession(payload, initial)
    expect(await read(actualUser(), sessionId)).toBeNull()
  })
  it('expires a grant after exactly thirty minutes even if the session is refreshed', async () => {
    const initial = binding()
    const start = Date.now()
    await approveSession(payload, initial, staff, start)
    vi.setSystemTime(start - 1)
    expect(await approvedStaff(payload, initial)).toBeNull()
    vi.setSystemTime(start + 1799999)
    expect(await approvedStaff(payload, initial)).toMatchObject(staff)
    vi.setSystemTime(start + 1800000)
    expect(await approvedStaff(payload, initial)).toBeNull()
    await approveSession(payload, { ...initial, sessionId: randomUUID() }, staff, Date.now())
    expect(records.size).toBe(1)
  })
  it('never renews a consumed challenge, even at expiry', async () => {
    const challenge = { nonce: randomUUID(), expiresAt: Date.now() + 300000, retainUntil: Date.now() + 3300000 }
    expect(await challengeConsumed(payload, challenge.nonce)).toBe(false)
    await consumeChallenge(payload, challenge)
    await expect(consumeChallenge(payload, challenge)).rejects.toThrow()
    vi.advanceTimersByTime(300000)
    await expect(consumeChallenge(payload, challenge)).rejects.toThrow('Workspace challenge expired')
    expect(await challengeConsumed(payload, challenge.nonce)).toBe(true)
    await expect(consumeChallenge(payload, { ...challenge, expiresAt: Date.now() + 240000 })).rejects.toThrow()
    vi.advanceTimersByTime(3000000)
    await expect(consumeChallenge(payload, challenge)).rejects.toThrow()
    expect(records.size).toBe(0)
  })
  it('does not lend an editor approval to another principal, session, password flow or expired grant', () => {
    const first = { id: staff.staffId }
    expect(matchesPrincipalSession(first, sessionId, true)).toBe(false)
    expect(matchesPrincipalSession(first, sessionId, false)).toBe(true)
    bindWorkspacePrincipal(first, { ...staff, sessionId, expiresAt: Date.now() + 1 })
    expect(matchesPrincipalSession(first, sessionId, true)).toBe(true)
    expect(matchesPrincipalSession(first, sessionId, false)).toBe(false)
    expect(matchesPrincipalSession({ ...first }, sessionId, true)).toBe(false)
    expect(matchesPrincipalSession(first, randomUUID(), true)).toBe(false)
    vi.advanceTimersByTime(1)
    expect(matchesPrincipalSession(first, sessionId, true)).toBe(false)
  })
})

describe('Holding access with a verified Google session', () => {
  it('only exempts staff who still hold the approved role for this exact subject and session', async () => {
    const user = actualUser()
    await approveSession(payload, binding(), staff, Date.now())
    expect(await approveHoldingStaff(user, randomUUID(), localHeaders)).toBeNull()
    expect(holding.lookup).not.toHaveBeenCalled()
    holding.lookup.mockResolvedValueOnce(null).mockResolvedValueOnce(staff)
    expect(await approveHoldingStaff(user, sessionId, localHeaders)).toBeNull()
    const grant = await approveHoldingStaff(user, sessionId, localHeaders)
    expect(grant).toMatchObject({ staffId: staff.staffId, role: staff.role, sessionId })
    expect(holding.lookup).toHaveBeenLastCalledWith(payload, {
      userType: 'platform',
      supabaseUserId: subject,
      userEmail: email,
      workspace: grant,
    })
    await revokeSession(payload, binding())
    expect(await approveHoldingStaff(user, sessionId, localHeaders)).toBeNull()
    expect(holding.lookup).toHaveBeenCalledTimes(2)
  })

  it('keeps invalid provider identities and other environments out of private storage', async () => {
    const user = actualUser()
    expect(await approveHoldingStaff({ ...user, identities: [] }, sessionId, localHeaders)).toBeNull()
    vi.stubEnv('VERCEL_ENV', 'preview')
    expect(await approveHoldingStaff(user, sessionId, localHeaders)).toBeNull()
    expect(holding.getPayload).not.toHaveBeenCalled()
    expect(holding.lookup).not.toHaveBeenCalled()
  })
})

describe('Supabase identity association', () => {
  it('accepts a verified Google identity independently of other linked sign-in methods', () => {
    const user = actualUser()
    user.identities!.push({ ...user.identities![0]!, provider: 'email' })
    expect(linkedGoogleIdentity(user)).toEqual({ id: provider.googleId, email })
  })
  it('rejects a conflicting or absent provider identity or an unverified primary address', () => {
    const user = actualUser()
    const google = user.identities![0]!
    const data = google.identity_data!
    for (const other of [
      { ...user, id: '' },
      { ...user, app_metadata: { user_type: 'patient' } },
      { ...user, app_metadata: { provider: 'google', providers: ['google'] } },
      { ...user, app_metadata: { user_type: 'platform', onboarding_key: 'reserved' } },
      { ...user, email_confirmed_at: undefined },
      { ...user, identities: undefined },
      { ...user, identities: [] },
      { ...user, identities: [google, google] },
      {
        ...user,
        email: 'foreign@example.com',
        identities: [{ ...google, identity_data: { ...data, email: 'foreign@example.com' } }],
      },
      {
        ...user,
        email: '@findmydoc.eu',
        identities: [{ ...google, identity_data: { ...data, email: '@findmydoc.eu' } }],
      },
      ...[
        { provider: 'email' },
        { user_id: 'other' },
        { id: '', identity_data: { ...data, sub: '' } },
        { identity_data: undefined },
        { identity_data: { ...data, sub: 'other' } },
        { identity_data: { ...data, email_verified: false } },
        { identity_data: { ...data, email: 'other@findmydoc.eu' } },
      ].map((change) => ({ ...user, identities: [{ ...google, ...change }] })),
    ])
      expect(linkedGoogleIdentity(other)).toBeNull()
  })
})
