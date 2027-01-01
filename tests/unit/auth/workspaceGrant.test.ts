import { randomUUID } from 'node:crypto'
import type { User } from '@supabase/supabase-js'
import type { Payload, PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bindProtocolStorage,
  changeWorkspaceSession,
  lockStaffGrants,
  publishStaffRelease,
  readGrantVersions,
} from '@/auth/actions/protocol/storage'
import {
  approvedStaff,
  approveSession as approveVerifiedSession,
  challengeConsumed,
  consumeChallenge,
  revokeSession,
  revokeWorkspaceAccess,
  workspaceRevision,
} from '@/auth/workspace/approvals'
import {
  bindWorkspacePrincipal,
  linkedGoogleIdentity,
  matchesPrincipalSession,
  workspaceApproval,
} from '@/auth/workspace/access'
import { workspaceConfiguration } from '@/auth/workspace/configuration'
import { approveHoldingStaff } from '@/auth/workspace/holding'
import {
  productionRelease,
  productionWorkspace,
  workspaceOrigin,
  workspaceProvider,
} from '../../fixtures/workspaceSignIn'
import { mockAbortTimeout, stallMembershipCheck } from '../helpers/abortTimeout'
import { workspaceGrantStore } from '../helpers/workspaceGrantStore'

const staff = { staffId: 12, role: 'admin' as const }
const { records, payload, beforeCreate, staffById, staffLookup, patientLookup, recordRights, nextId } =
  workspaceGrantStore(staff.staffId)
function approveSession(
  payload: Payload,
  binding: Parameters<typeof approveVerifiedSession>[1],
  observed: Parameters<typeof approveVerifiedSession>[2],
  checkedAt: number,
) {
  return approveVerifiedSession(payload, binding, observed, { role: observed.role, checkedAt, id: nextId() })
}
const afterCommit = vi.fn()
const snapshots = new WeakMap<PayloadRequest, typeof records>()
const holding = vi.hoisted(() => ({ getPayload: vi.fn(), lookup: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/auth/utilities/userLookup', () => ({ findUserBySupabaseId: holding.lookup }))
vi.mock('payload', () => ({
  getPayload: holding.getPayload,
  createLocalReq: async ({ req }: { req?: PayloadRequest }, payload: Payload) => ({ ...req, payload }),
  initTransaction: async (req: PayloadRequest) => {
    req.transactionID = randomUUID()
    snapshots.set(req, new Map(records))
    return true
  },
  commitTransaction: (req: PayloadRequest) => {
    snapshots.delete(req)
    return afterCommit()
  },
  killTransaction: (req: PayloadRequest) => {
    records.clear()
    for (const [key, record] of snapshots.get(req)!) records.set(key, record)
    snapshots.delete(req)
  },
}))

const localHeaders = new Headers({ host: new URL(workspaceOrigin).host })
const subject = randomUUID()
const email = 'offline@findmydoc.eu'
const principal = { id: staff.staffId, role: staff.role, supabaseUserId: subject, email }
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
  holding.lookup.mockReset()
  beforeCreate.mockReset()
  afterCommit.mockReset()
  staffLookup.mockReset().mockResolvedValue(principal)
  patientLookup.mockReset()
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
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Private per-session Workspace grant', () => {
  const moderation = 'conversation-moderation'
  const retention = 'inquiry-retention'

  it('refuses a previously approved support session during an administrator continuity check', async () => {
    provider = await workspaceProvider(subject, email, 'production')
    provider.install()
    const headers = new Headers({ host: new URL(provider.origin).host })
    const active = { ...binding(), config: workspaceConfiguration(headers)! }
    staffLookup.mockResolvedValueOnce({ ...principal, role: 'support' })
    expect(await approveSession(payload, active, { ...staff, role: 'support' }, Date.now())).toBe(true)
    expect(await approvedStaff(payload, active)).toMatchObject({ role: 'support' })
    vi.stubEnv('VERCEL', undefined)
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', undefined)
    const initial = await publishStaffRelease(payload, null, { phase: 'password', release: productionRelease })
    staffById.mockResolvedValueOnce(principal)
    await publishStaffRelease(payload, initial, {
      phase: 'continuity',
      release: productionRelease,
      workspace: productionWorkspace,
      admin: { id: staff.staffId, subject },
      expiresAt: Date.now() + 300000,
    })
    provider.install()
    const approval = workspaceApproval(payload, headers)!
    expect(await approval(actualUser(), sessionId)).toBeNull()
    expect(await approveSession(payload, { ...active, sessionId: provider.secondSession }, staff, Date.now())).toBe(
      true,
    )
    expect(await approval(actualUser(), provider.secondSession)).toMatchObject(staff)
  })

  it('requires an active, unchanged transaction to lock or grant staff rights', async () => {
    const req = { payload } as PayloadRequest
    await expect(lockStaffGrants(req, staff.staffId)).rejects.toThrow('Missing staff grant transaction.')
    req.transactionID = randomUUID()
    const pending = lockStaffGrants(req, staff.staffId)
    req.transactionID = randomUUID()
    await expect(pending).rejects.toThrow('Staff grant transaction changed.')
  })

  it('honors committed v1 staff grants from a second instance without writing grants during cleanup', async () => {
    const key = 'auth-workspace:v1:capabilities:74f4c4f9fb64a87b37a082d7c3fd0e032aa2db28def6fd7709f57e140a689eb3'
    const data = { [moderation]: 109, [retention]: 115 }
    const previous = { key, id: nextId(), data }
    records.set(key, previous)
    const peer = Object.create(payload) as Payload
    peer.secret = randomUUID()
    expect(await readGrantVersions(peer, 12)).toEqual(data)
    expect(await lockStaffGrants({ payload: peer, transactionID: randomUUID() } as PayloadRequest, 12)).toEqual(data)
    expect(records.get(key)).toEqual(previous)
  })

  it('preserves new grants on a delayed removal and retires them after a later confirmed recheck', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    await recordRights([], [moderation, retention])
    const grants = await readGrantVersions(payload, staff.staffId)
    await recordRights([retention], [retention, moderation])
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention, moderation] })
    await revokeWorkspaceAccess(payload, { ...active, grants }, staff, 'removed')
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [moderation] } }),
    )
    expect(await approvedStaff(payload, active)).toBeNull()
    const next = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, next, staff, Date.now())).toBe(true)
    staffLookup.mockResolvedValue({ ...principal, capabilities: [moderation] })
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    expect(await approvedStaff(payload, next)).toBeNull()
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it('applies a second loss covering a newer grant after the first cleanup completed', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    await recordRights([], [retention])
    const earlier = { ...active, grants: await readGrantVersions(payload, staff.staffId) }
    await recordRights([retention], [retention, moderation])
    const later = { ...active, grants: await readGrantVersions(payload, staff.staffId) }
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention, moderation] })
    await revokeWorkspaceAccess(payload, earlier, staff, 'removed')
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [moderation] } }),
    )
    staffLookup.mockResolvedValue({ ...principal, capabilities: [moderation] })
    await revokeWorkspaceAccess(payload, later, staff, 'removed')
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it('keeps a pending loss covering both rights when an older loss covers only one', async () => {
    const active = binding()
    await recordRights([], [retention])
    const earlier = { ...active, grants: await readGrantVersions(payload, staff.staffId) }
    await recordRights([retention], [retention, moderation])
    const later = { ...active, grants: await readGrantVersions(payload, staff.staffId) }
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention, moderation] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, later, staff, 'removed')).rejects.toThrow()
    await revokeWorkspaceAccess(payload, earlier, staff, 'removed')
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it('binds a pending removal to the same staff role and configuration across a suspension', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, active, staff, 'removed')).rejects.toThrow()
    const pending = { ...active, revision: await workspaceRevision(payload, subject) }
    const other = { ...pending, config: { ...pending.config, clientId: 'other' } }
    await expect(approveSession(payload, other, staff, Date.now())).rejects.toThrow(
      'Pending Workspace removal mismatch',
    )
    staffLookup.mockResolvedValue({ ...principal, role: 'support', capabilities: [retention] })
    await expect(approveSession(payload, pending, { ...staff, role: 'support' }, Date.now())).rejects.toThrow(
      'Pending Workspace removal mismatch',
    )
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    await expect(revokeWorkspaceAccess(payload, other, staff, 'suspended')).rejects.toThrow(
      'Pending Workspace removal mismatch',
    )
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).toHaveBeenCalledTimes(1)
    expect(await approveSession(payload, pending, staff, Date.now())).toBe(true)
    expect(payload.update).toHaveBeenCalledTimes(2)
  })

  it('preserves grants committed after two losses even when the first cleanup failed', async () => {
    const active = binding()
    await recordRights([], [retention, moderation])
    const check = { ...active, grants: await readGrantVersions(payload, staff.staffId) }
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention, moderation] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, check, staff, 'removed')).rejects.toThrow()
    await recordRights([retention], [retention, moderation])
    await revokeWorkspaceAccess(payload, check, staff, 'removed')
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [moderation] } }),
    )
  })

  async function unversionedRemoval() {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, active, staff, 'removed')).rejects.toThrow()
    const marker = Array.from(records.values())[0]!
    marker.data = { removal: marker.data.removal }
    return { ...active, revision: await workspaceRevision(payload, subject) }
  }

  it('honors an unversioned pending removal only for its original account', async () => {
    const pending = await unversionedRemoval()
    const foreign = { ...pending, identity: { ...pending.identity, id: 'foreign' } }
    await expect(approveSession(payload, foreign, staff, Date.now())).rejects.toThrow(
      'Pending Workspace removal mismatch',
    )
    expect(await approveSession(payload, pending, staff, Date.now())).toBe(true)
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it('merges a fresh loss with an unversioned pending removal without dropping a later grant', async () => {
    const pending = await unversionedRemoval()
    await recordRights([retention], [retention, moderation])
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention, moderation] })
    await revokeWorkspaceAccess(payload, pending, staff, 'removed')
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [moderation] } }),
    )
  })

  function rejectGrantWrites(key: string) {
    if (key.includes(':capabilities:')) throw new Error('Grant storage unavailable')
  }

  it('revokes access before a grant lock failure and preserves the pending removal on suspension', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    beforeCreate.mockImplementation(rejectGrantWrites)
    await expect(revokeWorkspaceAccess(payload, active, staff, 'removed')).rejects.toThrow('Grant storage unavailable')
    expect(await approvedStaff(payload, active)).toBeNull()
    const pending = { ...active, revision: await workspaceRevision(payload, subject) }
    await revokeWorkspaceAccess(payload, pending, staff, 'suspended')
    beforeCreate.mockReset()
    const next = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, next, staff, Date.now())).toBe(true)
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it('records a delayed loss before attempting grant cleanup during suspension', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const waiting = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    beforeCreate.mockImplementation(rejectGrantWrites)
    await expect(revokeWorkspaceAccess(payload, active, staff, 'removed')).rejects.toThrow('Grant storage unavailable')
    beforeCreate.mockReset()
    expect(await approveSession(payload, waiting, staff, Date.now())).toBe(false)
    const fresh = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, fresh, staff, Date.now())).toBe(true)
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it('revokes a staff member without capabilities even when grant storage is unavailable', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    staffLookup.mockResolvedValue(principal)
    beforeCreate.mockImplementation(rejectGrantWrites)
    await revokeWorkspaceAccess(payload, active, staff, 'removed')
    expect(await approvedStaff(payload, active)).toBeNull()
    const waiting = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    await revokeWorkspaceAccess(payload, active, staff, 'removed')
    expect(await approveSession(payload, waiting, staff, Date.now())).toBe(false)
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('finishes suspension without another write when storage goes offline after commit', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    expect(await approveSession(payload, active, staff, Date.now())).toBe(true)
    afterCommit.mockImplementationOnce(() => {
      beforeCreate.mockImplementation(() => {
        throw new Error('Storage offline')
      })
    })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it.each(['suspended', 'removed'] as const)(
    'completes group loss once when a second check reports %s between transactions',
    async (decision) => {
      const active = binding()
      staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
      afterCommit.mockImplementationOnce(async () => {
        await revokeWorkspaceAccess(payload, active, staff, decision)
      })
      await revokeWorkspaceAccess(payload, active, staff, 'removed')
      expect(payload.update).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
      )
      expect(await approveSession(payload, active, staff, Date.now())).toBe(false)
    },
  )

  it('does not complete a pending removal from a later period', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    afterCommit.mockImplementationOnce(async () => {
      const next = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
      expect(await approveSession(payload, next, staff, Date.now())).toBe(true)
      await recordRights([], [retention])
      const revision = await workspaceRevision(payload, subject)
      const grants = await readGrantVersions(payload, staff.staffId)
      vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
      await expect(revokeWorkspaceAccess(payload, { ...next, revision, grants }, staff, 'removed')).rejects.toThrow()
    })
    await revokeWorkspaceAccess(payload, active, staff, 'removed')
    expect(payload.update).toHaveBeenCalledTimes(2)
    const fresh = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, fresh, staff, Date.now())).toBe(true)
    expect(payload.update).toHaveBeenCalledTimes(3)
  })

  it('leaves a replacement approval intact if a sign-in completed the pending removal first', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    const next = { ...active, sessionId: randomUUID() }
    afterCommit.mockImplementationOnce(async () => {
      const revision = await workspaceRevision(payload, subject)
      expect(await approveSession(payload, { ...next, revision }, staff, Date.now())).toBe(true)
    })
    await revokeWorkspaceAccess(payload, active, staff, 'removed')
    expect(await approvedStaff(payload, next)).toMatchObject(staff)
    expect(payload.update).toHaveBeenCalledTimes(1)
  })

  it('does not apply an orphaned cleanup if its committed marker is missing', async () => {
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    afterCommit.mockImplementationOnce(() => records.clear())
    await revokeWorkspaceAccess(payload, binding(), staff, 'removed')
    expect(payload.update).not.toHaveBeenCalled()
    expect(await workspaceRevision(payload, subject)).toBeUndefined()
  })

  it('does not drop the earlier grant snapshot if a suspension follows failed removal', async () => {
    const active = binding()
    await recordRights([], [retention])
    const grants = await readGrantVersions(payload, staff.staffId)
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, { ...active, grants }, staff, 'removed')).rejects.toThrow()
    await recordRights([retention], [retention, moderation])
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention, moderation] })
    await revokeWorkspaceAccess(
      payload,
      { ...active, revision: await workspaceRevision(payload, subject) },
      staff,
      'suspended',
    )
    expect(
      await approveSession(
        payload,
        { ...active, revision: await workspaceRevision(payload, subject) },
        staff,
        Date.now(),
      ),
    ).toBe(true)
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [moderation] } }),
    )
  })

  it.each(['development', 'preview'] as const)(
    'limits %s session writers to the current runtime',
    async (environment) => {
      const target = await workspaceProvider(subject, email, environment)
      target.install()
      const prefix = 'auth-workspace:v1:' + environment + ':'
      const other = environment === 'development' ? 'preview' : 'development'
      const digest = '3a'.repeat(32)
      const lock = prefix + 'writer:' + digest
      const key = prefix + 'session:' + digest
      await changeWorkspaceSession(payload, digest, async (store) => {
        expect(records.has(lock)).toBe(true)
        await store.append(key, {})
        await expect(store.read(lock)).rejects.toThrow()
        await expect(store.readKeys([key, lock])).rejects.toThrow()
        await expect(store.append('auth-workspace:v1:' + other + ':session:' + digest, {})).rejects.toThrow()
      })
      expect(records.has(lock)).toBe(false)
      expect(records.has(key)).toBe(true)
      await consumeChallenge(payload, { nonce: randomUUID(), expiresAt: Date.now() + 1, retainUntil: Date.now() + 10 })
      expect([...records.keys()].filter((name) => name.startsWith(prefix + 'challenge:'))).toHaveLength(1)
    },
  )

  it('rejects session reads with a borrowed, missing or replaced transaction before querying Payload', async () => {
    const digest = '3a'.repeat(32)
    const namespace = 'auth-workspace:v1:development:session:'
    const key = namespace + digest
    await changeWorkspaceSession(payload, digest, async (store, req) => {
      await store.append(key, {})
      const owner = req.transactionID
      const find = vi.spyOn(payload, 'find')
      await expect(bindProtocolStorage(req, namespace).read(key)).rejects.toThrow()
      delete req.transactionID
      await expect(store.read(key)).rejects.toThrow()
      req.transactionID = randomUUID()
      await expect(store.read(key)).rejects.toThrow()
      expect(find).not.toHaveBeenCalled()
      req.transactionID = owner
      await expect(store.read(key)).resolves.toMatchObject({ key })
    })
  })

  it('rejects invalid writer digests and disabled runtimes before starting a session write', async () => {
    const write = vi.fn()
    const digest = 'a'.repeat(64)
    for (const invalid of ['', digest.slice(1), digest + 'a', 'g'.repeat(64), digest.toUpperCase(), ':' + digest])
      await expect(changeWorkspaceSession(payload, invalid, write)).rejects.toThrow('Invalid Workspace storage scope.')
    vi.stubEnv('VERCEL_ENV', 'production')
    await expect(changeWorkspaceSession(payload, digest, write)).rejects.toThrow('Workspace storage unavailable')
    expect(write).not.toHaveBeenCalled()
    expect(records.size).toBe(0)
  })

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
  it('serves a valid approval from one indexed read without contacting Directory', async () => {
    const active = binding()
    const start = Date.now()
    await approveSession(payload, active, staff, start)
    vi.advanceTimersByTime(1_799_999)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue(principal)
    const find = vi.spyOn(payload, 'find')
    expect(await approvedStaff(payload, active)).toEqual({ ...staff, sessionId, expiresAt: start + 1_800_000 })
    expect(find).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        collection: 'payload-kv',
        where: { key: { in: [expect.any(String), expect.any(String)] } },
        limit: 2,
      }),
    )
    expect(provider.calls).toMatchObject({ directory: 0, credentials: 0 })
  })
  it('renews only the requesting session with the narrower role and without the earlier grants', async () => {
    const active = binding()
    const younger = { ...active, sessionId: randomUUID() }
    staffLookup.mockResolvedValue({ ...principal, capabilities: [moderation, retention] })
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(60_000)
    await approveSession(payload, younger, staff, Date.now())
    vi.advanceTimersByTime(1_740_000)
    await provider.rotateWorkloadIdentity()
    provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
    const changed = { ...principal, role: 'support', capabilities: [] }
    vi.mocked(payload.update).mockResolvedValueOnce(changed as never)
    expect(await approvedStaff(payload, active)).toMatchObject({ staffId: staff.staffId, role: 'support' })
    expect(payload.update).toHaveBeenCalledExactlyOnceWith({
      collection: 'platformStaff',
      id: staff.staffId,
      data: { role: 'support', capabilities: [] },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
      depth: 0,
      req: expect.objectContaining({ payload }),
    })
    expect(await approvedStaff(payload, younger)).toBeNull()
    expect(await approvedStaff(payload, active)).toMatchObject({ staffId: staff.staffId, role: 'support' })
    expect(provider.calls.credentials).toBe(2)
  })

  it('rejects a delayed promotion after a newer unchanged role at the same time, even across instances', async () => {
    const active = binding()
    const observed = { ...staff, role: 'support' as const }
    staffLookup.mockResolvedValue({ ...principal, role: 'support', capabilities: [retention] })
    const checkedAt = Date.now()
    const first = { id: nextId(), role: 'support' as const, checkedAt }
    const promotion = { id: nextId(), role: 'admin' as const, checkedAt }
    const last = { id: nextId(), role: 'support' as const, checkedAt }
    const peer = Object.create(payload) as Payload
    const parallel = { ...active, sessionId: randomUUID() }
    expect(await approveVerifiedSession(payload, active, observed, last)).toBe(true)
    expect(await approveVerifiedSession(peer, parallel, observed, first)).toBe(true)
    const confirmations = Array.from(records.values()).filter(({ key }) =>
      key.startsWith('auth-workspace:v1:development:session:confirmed:'),
    )
    expect(confirmations.map(({ data }) => data)).toEqual([{ id: last.id }])
    for (const id of [promotion.id, last.id]) {
      const delayed = { ...active, sessionId: randomUUID() }
      expect(await approveVerifiedSession(peer, delayed, observed, { ...promotion, id })).toBe(false)
      expect(await approvedStaff(payload, delayed)).toBeNull()
    }
    expect(payload.update).not.toHaveBeenCalled()
    expect(await approvedStaff(payload, active)).toMatchObject(observed)
    expect(await approvedStaff(payload, parallel)).toMatchObject(observed)
  })

  it('revokes a promoted account and removes only grants covered by a concurrent loss', async () => {
    const active = binding()
    const original = { ...staff, role: 'support' as const }
    const capabilities = [retention, moderation]
    staffLookup.mockResolvedValue({ ...principal, role: original.role, capabilities })
    await recordRights([], capabilities)
    const loss = { ...active, grants: await readGrantVersions(payload, staff.staffId) }
    vi.mocked(payload.update).mockResolvedValueOnce({ ...principal, capabilities } as never)
    expect(
      await approveVerifiedSession(payload, active, original, { id: nextId(), role: 'admin', checkedAt: Date.now() }),
    ).toBe(true)
    staffLookup.mockResolvedValue({ ...principal, capabilities })
    await recordRights([retention], capabilities)
    await revokeWorkspaceAccess(payload, loss, original, 'removed')
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [moderation] } }),
    )
  })

  it('uses the verified role and identity across overlapping checks in a reactivated period', async () => {
    const active = binding()
    const support = { ...staff, role: 'support' as const }
    const member = { ...principal, role: support.role, capabilities: [retention] }
    staffLookup.mockResolvedValue(member)
    await revokeWorkspaceAccess(payload, active, support, 'suspended')
    const returning = { ...active, revision: await workspaceRevision(payload, subject) }
    const check = { id: nextId(), role: 'admin' as const, checkedAt: Date.now() }
    vi.mocked(payload.update).mockResolvedValueOnce({ ...principal, capabilities: [retention] } as never)
    expect(await approveVerifiedSession(payload, returning, support, check)).toBe(true)
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    await revokeWorkspaceAccess(payload, returning, support, 'removed')
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
    const renewed = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    const delayed = { ...renewed, sessionId: randomUUID() }
    expect(await approveVerifiedSession(payload, renewed, staff, { ...check, id: nextId(), role: support.role })).toBe(
      true,
    )
    staffLookup.mockResolvedValue(member)
    await revokeWorkspaceAccess(payload, active, support, 'removed')
    const foreign = { ...delayed, identity: { ...active.identity, id: 'foreign' } }
    expect(await approveVerifiedSession(payload, foreign, staff, { ...check, id: nextId() })).toBe(false)
    await revokeWorkspaceAccess(payload, foreign, staff, 'removed')
    expect(await approvedStaff(payload, renewed)).toMatchObject(support)
    const revision = await workspaceRevision(payload, subject)
    expect(revision?.generation).toBe(renewed.revision?.generation)
    expect(revision?.version).not.toBe(renewed.revision?.version)
    await revokeWorkspaceAccess(payload, delayed, staff, 'suspended')
    expect(await approvedStaff(payload, renewed)).toBeNull()
    expect(await approveVerifiedSession(payload, delayed, staff, { ...check, id: nextId() })).toBe(false)
    expect(payload.update).toHaveBeenCalledTimes(2)
    vi.mocked(payload.update).mockResolvedValueOnce({ ...member, capabilities: [] } as never)
    await revokeWorkspaceAccess(payload, delayed, staff, 'removed')
    expect(payload.update).toHaveBeenCalledTimes(3)
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it.each(['intact', 'signed out', 'invalid proof'] as const)(
    'requires the original renewal to apply a later role without reopening its session (%s)',
    async (state) => {
      const active = binding()
      const observed = { ...staff, role: 'support' as const }
      const promoted = { ...active, sessionId: randomUUID() }
      const member = { ...principal, role: observed.role, capabilities: [retention] }
      staffLookup.mockResolvedValue(member)
      await approveSession(payload, active, observed, Date.now())
      vi.advanceTimersByTime(1_800_000)
      await provider.rotateWorkloadIdentity()
      provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
      const promotion = { id: nextId(), role: 'admin' as const, checkedAt: Date.now() }
      const network = globalThis.fetch
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init)
        const response = await network(request)
        if (request.url.includes('/users/')) {
          const admin = { ...principal, capabilities: [retention] }
          vi.mocked(payload.update).mockResolvedValueOnce(admin as never)
          await approveVerifiedSession(payload, promoted, observed, promotion)
          staffLookup.mockResolvedValue(admin)
          if (state === 'signed out') await revokeSession(payload, active)
          if (state === 'invalid proof') {
            const original = Array.from(records.values()).find(({ data }) => data.role === 'support')!
            original.data.proof = 'a'.repeat(64)
          }
        }
        return response
      })
      expect(await approvedStaff(payload, active)).toBeNull()
      if (state === 'intact') {
        expect(payload.update).toHaveBeenLastCalledWith(
          expect.objectContaining({ id: staff.staffId, data: { role: 'support', capabilities: [] } }),
        )
        expect(await approvedStaff(payload, promoted)).toBeNull()
      } else {
        expect(payload.update).toHaveBeenCalledTimes(1)
        expect(await approvedStaff(payload, promoted)).toMatchObject(staff)
      }
    },
  )

  it.each([
    ['admin', 'content-manager', true],
    ['support', 'content-manager', true],
    ['content-manager', 'support', true],
    ['support', 'admin', false],
    ['content-manager', 'admin', false],
  ] as const)('approves %s to %s with the persisted rights', async (from, role, clear) => {
    const active = binding()
    const observed = { ...staff, role: from }
    const privileges = [moderation, retention]
    const before = { ...principal, role: from, capabilities: privileges }
    staffLookup.mockResolvedValue(before)
    await approveSession(payload, active, observed, Date.now())
    const next = { ...active, sessionId: randomUUID() }
    const after = { ...before, role, capabilities: clear ? [] : privileges }
    vi.mocked(payload.update).mockResolvedValueOnce(after as never)
    const result = await approveVerifiedSession(payload, next, observed, { id: nextId(), role, checkedAt: Date.now() })
    expect(result).toBe(true)
    const data = clear ? { role, capabilities: [] } : { role }
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: staff.staffId, data }))
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(await approvedStaff(payload, next)).toMatchObject({ staffId: staff.staffId, role })
  })

  it.each([
    { id: 21, role: 'support', capabilities: [] },
    { id: 12, role: 'admin', capabilities: [] },
    { id: 12, role: 'support', capabilities: [retention] },
  ])('withholds approval when the stored transition is inconsistent, case %#', async (saved) => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [moderation, retention] })
    vi.mocked(payload.update).mockResolvedValueOnce(saved as never)
    await expect(
      approveVerifiedSession(payload, active, staff, {
        id: nextId(),
        role: 'support',
        checkedAt: Date.now(),
      }),
    ).rejects.toThrow('Workspace staff update failed')
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it.each([-1_800_000, 1])('rejects approval outside the 30-minute window by %i ms', async (offset) => {
    const active = binding()
    await expect(approveSession(payload, active, staff, Date.now() + offset)).rejects.toThrow(
      'Workspace approval expired',
    )
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it('does not change another principal if the binding changes before the transition commits', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, id: 21 })
    const check = { id: nextId(), role: 'support' as const, checkedAt: Date.now() }
    expect(await approveVerifiedSession(payload, active, staff, check)).toBe(false)
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('binds confirmation order to the subject and advances it on renewal', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    const earlier = { id: nextId(), role: 'support' as const, checkedAt: Date.now() }
    await provider.rotateWorkloadIdentity()
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
    const pending = { ...active, sessionId: randomUUID() }
    expect(await approveVerifiedSession(payload, pending, staff, earlier)).toBe(false)
    expect(payload.update).not.toHaveBeenCalled()
    const other = { ...pending, subject: randomUUID() }
    staffLookup.mockResolvedValue({ ...principal, supabaseUserId: other.subject, capabilities: [] })
    expect(await approveVerifiedSession(payload, other, staff, earlier)).toBe(true)
    expect(await approvedStaff(payload, other)).toMatchObject({ role: 'support' })
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
  })

  it('finishes pending removal before a promotion without restoring prior grants', async () => {
    const active = binding()
    const observed = { ...staff, role: 'support' as const }
    staffLookup.mockResolvedValue({ ...principal, role: observed.role, capabilities: [retention, moderation] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, active, observed, 'removed')).rejects.toThrow()
    const returning = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    const check = { id: nextId(), role: 'admin' as const, checkedAt: Date.now() }
    expect(await approveVerifiedSession(payload, returning, observed, check)).toBe(true)
    expect(payload.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: staff.staffId,
        data: { role: 'admin', capabilities: [] },
      }),
    )
    expect(await approvedStaff(payload, returning)).toMatchObject(staff)
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it('promotes a legacy staff record with no capability field without creating grants', async () => {
    const active = binding()
    const observed = { ...staff, role: 'support' as const }
    staffLookup.mockResolvedValue({ ...principal, role: observed.role })
    const check = { id: nextId(), role: 'admin' as const, checkedAt: Date.now() }
    expect(await approveVerifiedSession(payload, active, observed, check)).toBe(true)
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: { role: 'admin' } }))
  })

  it('resumes the same role without another write if the pending grants have already been removed', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Synthetic staff update failed'))
    await expect(revokeWorkspaceAccess(payload, active, staff, 'removed')).rejects.toThrow()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [] })
    const next = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, next, staff, Date.now())).toBe(true)
    expect(await approvedStaff(payload, next)).toMatchObject(staff)
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).toHaveBeenCalledTimes(1)
  })

  it('requires a new check at thirty minutes and retains the signed session through other sign-ins', async () => {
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
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue(principal)
    expect(await approvedStaff(payload, initial)).toEqual({ ...staff, sessionId, expiresAt: start + 3_600_000 })
  })
  it('uses the subject bound to the verified Google identity before loading Payload', async () => {
    await approveSession(payload, binding(), staff, Date.now())
    const user = actualUser()
    user.id = randomUUID()
    user.identities = [{ ...user.identities![0]!, user_id: user.id }]
    const pending = workspaceApproval(payload, localHeaders)!(user, sessionId)
    user.id = subject
    expect(await pending).toBeNull()
  })
  it('rejects a delayed sign-in after a newer revocation at the same instant', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    const pending = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    staffLookup.mockResolvedValue({ id: staff.staffId, role: staff.role, supabaseUserId: subject, email })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    expect(await approveSession(payload, pending, staff, Date.now())).toBe(false)
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(await approvedStaff(payload, pending)).toBeNull()
    staffLookup.mockResolvedValue({ ...principal, capabilities: ['conversation-moderation'] })
    const next = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, next, staff, Date.now())).toBe(true)
    await revokeWorkspaceAccess(payload, pending, staff, 'removed')
    expect(await approvedStaff(payload, next)).toMatchObject(staff)
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).not.toHaveBeenCalled()
    const parallel = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, parallel, staff, Date.now())).toBe(true)
    expect(await approvedStaff(payload, next)).toMatchObject(staff)
    expect(await approvedStaff(payload, parallel)).toMatchObject(staff)
  })

  it.each(['removed', 'suspended'] as const)(
    'blocks a waiting approval after a second confirmed denial (%s) even without capabilities',
    async (reason) => {
      const active = binding()
      staffLookup.mockResolvedValue({ ...principal, capabilities: [] })
      await revokeWorkspaceAccess(payload, active, staff, 'suspended')
      const pending = { ...active, revision: await workspaceRevision(payload, subject) }
      await revokeWorkspaceAccess(payload, active, staff, reason)
      expect(await approveSession(payload, pending, staff, Date.now())).toBe(false)
      expect(await approvedStaff(payload, pending)).toBeNull()
      expect(payload.update).not.toHaveBeenCalled()
      const fresh = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
      expect(await approveSession(payload, fresh, staff, Date.now())).toBe(true)
      expect(await approvedStaff(payload, fresh)).toMatchObject(staff)
    },
  )

  it('preserves a later grant while blocking older approvals during suspension', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: ['inquiry-retention'] })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const restored = { ...active, revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, restored, staff, Date.now())).toBe(true)
    const check = { ...active, revision: await workspaceRevision(payload, subject) }
    const parallel = { ...check, sessionId: randomUUID() }
    await revokeWorkspaceAccess(payload, check, staff, 'suspended')
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).not.toHaveBeenCalled()
    const revision = await workspaceRevision(payload, subject)
    await revokeWorkspaceAccess(payload, { ...parallel, revision: undefined }, staff, 'removed')
    await revokeWorkspaceAccess(
      payload,
      { ...parallel, identity: { ...parallel.identity, id: 'foreign' } },
      staff,
      'removed',
    )
    expect(await workspaceRevision(payload, subject)).toEqual(revision)
    expect(payload.update).not.toHaveBeenCalled()
    await revokeWorkspaceAccess(payload, parallel, staff, 'suspended')
    const waiting = { ...active, sessionId: randomUUID(), revision }
    expect(await approveSession(payload, waiting, staff, Date.now())).toBe(false)
    await revokeWorkspaceAccess(payload, parallel, staff, 'removed')
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
    await recordRights([], [moderation])
    staffLookup.mockResolvedValue({ ...principal, capabilities: [moderation] })
    await revokeWorkspaceAccess(payload, parallel, staff, 'removed')
    expect(payload.update).toHaveBeenCalledTimes(1)
  })

  it('accepts removal from any matching check during an uninterrupted suspension', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: ['inquiry-retention'] })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const first = { ...active, revision: await workspaceRevision(payload, subject) }
    await approveSession(payload, first, staff, Date.now())
    const before = { ...active, revision: await workspaceRevision(payload, subject) }
    await revokeWorkspaceAccess(payload, before, staff, 'suspended')
    const during = { ...active, revision: await workspaceRevision(payload, subject) }
    await revokeWorkspaceAccess(payload, during, staff, 'suspended')
    await revokeWorkspaceAccess(
      payload,
      { ...active, revision: await workspaceRevision(payload, subject) },
      staff,
      'suspended',
    )
    expect(await approveSession(payload, { ...during, sessionId: randomUUID() }, staff, Date.now())).toBe(false)
    await revokeWorkspaceAccess(payload, active, staff, 'removed')
    await revokeWorkspaceAccess(payload, first, staff, 'removed')
    expect(payload.update).not.toHaveBeenCalled()
    await revokeWorkspaceAccess(payload, during, staff, 'removed')
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it('keeps parallel approvals but discards denials checked before reactivation', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: ['inquiry-retention'] })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const first = { ...active, revision: await workspaceRevision(payload, subject) }
    const peer = { ...first, sessionId: randomUUID() }
    expect(await approveSession(payload, first, staff, Date.now())).toBe(true)
    expect(await approveSession(payload, { ...active, sessionId: randomUUID() }, staff, Date.now())).toBe(false)
    expect(await approveSession(payload, peer, staff, Date.now())).toBe(true)
    await revokeWorkspaceAccess(payload, first, staff, 'removed')
    await revokeWorkspaceAccess(payload, first, staff, 'suspended')
    expect(await approvedStaff(payload, first)).toMatchObject(staff)
    expect(await approvedStaff(payload, peer)).toMatchObject(staff)
    expect(payload.update).not.toHaveBeenCalled()
    await revokeWorkspaceAccess(
      payload,
      { ...peer, revision: await workspaceRevision(payload, subject) },
      staff,
      'removed',
    )
    expect(await approvedStaff(payload, first)).toBeNull()
    expect(await approvedStaff(payload, peer)).toBeNull()
    expect(payload.update).toHaveBeenCalledTimes(1)
  })

  it('reads the original revision of a settled v1 marker while rotating its storage record on new suspension', async () => {
    const active = binding()
    staffLookup.mockResolvedValue(principal)
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const marker = Array.from(records.values())[0]!
    const revision = marker.id
    records.set(marker.key, { ...marker, id: nextId(), data: { revision } })
    const restored = { ...active, revision: await workspaceRevision(payload, subject) }
    expect(restored.revision?.version).toBe(revision)
    expect(await approveSession(payload, restored, staff, Date.now())).toBe(true)
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
    await revokeWorkspaceAccess(payload, restored, staff, 'suspended')
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it('requires the newest suspension for a positive result even if the earlier one also saw suspension', async () => {
    const active = binding()
    staffLookup.mockResolvedValue(principal)
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const earlier = { ...active, revision: await workspaceRevision(payload, subject) }
    await revokeWorkspaceAccess(payload, earlier, staff, 'suspended')
    const latest = { ...active, revision: await workspaceRevision(payload, subject) }
    expect(await approveSession(payload, latest, staff, Date.now())).toBe(true)
    const delayed = { ...earlier, sessionId: randomUUID() }
    expect(await approveSession(payload, delayed, staff, Date.now())).toBe(false)
    expect(await approvedStaff(payload, delayed)).toBeNull()
    expect(await approvedStaff(payload, latest)).toMatchObject(staff)
  })

  it('discards pending approvals and removals when the originating marker is absent in another environment', async () => {
    const active = binding()
    staffLookup.mockResolvedValue({ ...principal, capabilities: [retention] })
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    const revision = await workspaceRevision(payload, subject)
    const pending = { ...active, revision }
    const preview = await workspaceProvider(subject, email, 'preview')
    preview.install()
    expect(await approveSession(payload, pending, staff, Date.now())).toBe(false)
    await revokeWorkspaceAccess(payload, pending, staff, 'removed')
    expect(await workspaceRevision(payload, subject)).toBeUndefined()
    expect(payload.update).not.toHaveBeenCalled()
    provider.install()
    expect(await workspaceRevision(payload, subject)).toEqual(revision)
  })

  it('honors pending group loss after a different server stored the v1 suspension', async () => {
    const active = { ...binding(), subject: '7c9a7780-526e-49ed-8a17-13bb9c78b238' }
    const peer = Object.create(payload) as Payload
    peer.secret = 'offline'
    staffLookup.mockResolvedValue({ ...principal, supabaseUserId: active.subject, capabilities: ['inquiry-retention'] })
    const key =
      'auth-workspace:v1:development:session:revoked:56c8b467aa8b991984402f576905a5a582f5ab82861c9e5e98a0ad588e39710e'
    const data = { suspension: '58e32b793df9b0ae5e61fad35ead986238fa7d8c651fd3b6061eba982b0c2b7a' }
    const id = nextId()
    records.set(key, { key, id, data })
    expect(await workspaceRevision(peer, active.subject)).toMatchObject({ version: id })
    await revokeWorkspaceAccess(peer, active, staff, 'removed')
    expect(payload.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: staff.staffId, data: { capabilities: [] } }),
    )
  })

  it('does not repeat updates if capabilities disappeared before the revoked staff record can be cleared', async () => {
    const active = binding()
    const current = { id: staff.staffId, role: staff.role, supabaseUserId: subject, email }
    staffLookup.mockResolvedValueOnce({ ...current, capabilities: ['inquiry-retention'] }).mockResolvedValue(current)
    await approveSession(payload, active, staff, Date.now())
    await revokeWorkspaceAccess(payload, active, staff, 'removed')
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(payload.update).not.toHaveBeenCalled()
    const next = { ...active, sessionId: randomUUID(), revision: await workspaceRevision(payload, subject) }
    await approveSession(payload, next, staff, Date.now())
    expect(await approvedStaff(payload, next)).toMatchObject(staff)
    const removal = { ...next, revision: await workspaceRevision(payload, subject) }
    await revokeWorkspaceAccess(payload, removal, staff, 'removed')
    expect(await approvedStaff(payload, next)).toBeNull()
    const revision = await workspaceRevision(payload, subject)
    await recordRights([], [moderation])
    staffLookup.mockResolvedValue({ ...current, capabilities: [moderation] })
    await revokeWorkspaceAccess(payload, removal, staff, 'removed')
    const waiting = { ...active, sessionId: randomUUID(), revision }
    expect(await approveSession(payload, waiting, staff, Date.now())).toBe(false)
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('only clears current capabilities on confirmed removal and rotates the revocation after repeated loss', async () => {
    const active = binding()
    const current = { id: staff.staffId, role: staff.role, supabaseUserId: subject, email }
    staffLookup.mockResolvedValue({ ...current, capabilities: ['conversation-moderation'] })
    await approveSession(payload, active, staff, Date.now())
    await revokeWorkspaceAccess(payload, active, staff, 'suspended')
    expect(payload.update).not.toHaveBeenCalled()
    const first = await workspaceRevision(payload, subject)
    const restored = { ...active, sessionId: randomUUID(), revision: first }
    await approveSession(payload, restored, staff, Date.now())
    await revokeWorkspaceAccess(
      payload,
      { ...restored, revision: await workspaceRevision(payload, subject) },
      staff,
      'removed',
    )
    expect(payload.update).toHaveBeenCalledExactlyOnceWith({
      collection: 'platformStaff',
      id: staff.staffId,
      data: { capabilities: [] },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
      depth: 0,
      req: expect.objectContaining({ payload }),
    })
    const next = await workspaceRevision(payload, subject)
    expect(next).toBeDefined()
    expect(next).not.toEqual(first)
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(await approvedStaff(payload, restored)).toBeNull()
    staffLookup.mockResolvedValue({ ...current, capabilities: [] })
    await revokeWorkspaceAccess(payload, { ...active, revision: next }, staff, 'removed')
    expect(await workspaceRevision(payload, subject)).not.toEqual(next)
    expect(payload.update).toHaveBeenCalledTimes(1)
  })

  it('leaves other staff and incompatible bindings untouched during revocation', async () => {
    const active = binding()
    const current = {
      id: staff.staffId,
      role: staff.role,
      supabaseUserId: subject,
      email,
      capabilities: ['inquiry-retention'],
    }
    await approveSession(payload, active, staff, Date.now())
    for (const other of [
      null,
      { id: staff.staffId, supabaseUserId: subject, email },
      { ...current, id: 21 },
      { ...current, role: 'support' },
      { ...current, supabaseUserId: randomUUID() },
      { ...current, email: 'another-' + email },
    ]) {
      staffLookup.mockResolvedValue(other)
      await revokeWorkspaceAccess(payload, active, staff, 'removed')
      expect(await workspaceRevision(payload, subject)).toBeUndefined()
    }
    expect(payload.update).not.toHaveBeenCalled()
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
  })

  it('keeps a failed removal bound to its original account until a trusted update succeeds', async () => {
    const active = binding()
    const current = {
      id: staff.staffId,
      role: staff.role,
      supabaseUserId: subject,
      email,
      capabilities: ['inquiry-retention'],
    }
    staffLookup.mockResolvedValue(current)
    await approveSession(payload, active, staff, Date.now())
    vi.mocked(payload.update).mockRejectedValueOnce(new Error('Update unavailable'))
    await expect(revokeWorkspaceAccess(payload, active, staff, 'removed')).rejects.toThrow('Update unavailable')
    expect(await approvedStaff(payload, active)).toBeNull()
    const revision = await workspaceRevision(payload, subject)
    const pending = { ...active, sessionId: randomUUID(), revision }
    const encoded = JSON.stringify(Array.from(records.values()))
    for (const value of [email, subject, provider.googleId, payload.secret]) expect(encoded).not.toContain(value)
    for (const other of [
      { ...pending, identity: { ...pending.identity, id: 'foreign' } },
      { ...pending, identity: { ...pending.identity, email: 'other-' + email } },
    ]) {
      await expect(approveSession(payload, other, staff, Date.now())).rejects.toThrow(
        'Pending Workspace removal mismatch',
      )
    }
    await expect(approveSession(payload, pending, { ...staff, staffId: 13 }, Date.now())).rejects.toThrow(
      'Pending Workspace removal mismatch',
    )
    staffLookup.mockResolvedValueOnce(null)
    await expect(approveSession(payload, pending, staff, Date.now())).rejects.toThrow('Workspace staff unavailable')
    expect(payload.update).toHaveBeenCalledTimes(1)
    expect(await approvedStaff(payload, pending)).toBeNull()
    expect(await approveSession(payload, pending, staff, Date.now())).toBe(true)
    expect(payload.update).toHaveBeenCalledTimes(2)
    expect(await approvedStaff(payload, pending)).toMatchObject(staff)
    expect(await approvedStaff(payload, active)).toBeNull()
  })

  it.each(['renewal', 'removal', 'suspension'])(
    'rejects a conflicting address before %s in the active transaction',
    async (decision) => {
      const active = binding()
      await approveSession(payload, active, staff, Date.now())
      vi.advanceTimersByTime(1_800_000)
      await provider.rotateWorkloadIdentity()
      staffLookup.mockResolvedValue({ ...principal, capabilities: ['conversation-moderation'] })
      if (decision === 'removal') provider.groups.set(provider.roleGroups.admin, { members: [] })
      if (decision === 'suspension') provider.account.suspended = true
      patientLookup.mockImplementation(async (req?: PayloadRequest) =>
        req?.transactionID ? { id: 32, supabaseUserId: randomUUID(), email: email.toUpperCase() } : null,
      )
      expect(await approvedStaff(payload, active)).toBeNull()
      expect(await workspaceRevision(payload, subject)).toBeUndefined()
      expect(payload.update).not.toHaveBeenCalled()
      expect(provider.calls.credentials).toBe(2)
      patientLookup.mockResolvedValue(null)
      provider.account.suspended = false
      provider.groups.set(provider.roleGroups.admin, { members: [provider.direct] })
      expect(await approvedStaff(payload, active)).toMatchObject(staff)
      expect(provider.calls.credentials).toBe(4)
    },
  )

  it('requires the current principal at both ends of a delayed verification', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValueOnce(principal).mockResolvedValueOnce(null)
    expect(await approvedStaff(payload, active)).toBeNull()
    staffLookup.mockResolvedValue(principal)
    expect(await approvedStaff(payload, active)).toMatchObject(staff)
    expect(provider.calls.directory).toBe(10)
  })

  it.each(['active', 'suspended', 'removed'])(
    'keeps the %s result scoped correctly when the initiating session signs out',
    async (status) => {
      const active = binding()
      const younger = { ...active, sessionId: randomUUID() }
      await approveSession(payload, active, staff, Date.now())
      vi.advanceTimersByTime(60_000)
      await approveSession(payload, younger, staff, Date.now())
      vi.advanceTimersByTime(1_740_000)
      await provider.rotateWorkloadIdentity()
      staffLookup.mockResolvedValue({ ...principal, capabilities: ['inquiry-retention'] })
      if (status === 'suspended') provider.account.suspended = true
      if (status === 'removed') provider.groups.set(provider.roleGroups.admin, { members: [] })
      const network = globalThis.fetch
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init)
        const response = await network(request)
        if (request.url.includes('/users/')) await revokeSession(payload, active)
        return response
      })
      expect(await approvedStaff(payload, active)).toBeNull()
      if (status === 'active') expect(await approvedStaff(payload, younger)).toMatchObject(staff)
      else expect(await approvedStaff(payload, younger)).toBeNull()
      expect(payload.update).toHaveBeenCalledTimes(status === 'removed' ? 1 : 0)
      expect(provider.calls.credentials).toBe(2)
    },
  )

  it('skips Directory if logout removed the approval before the server could claim the check', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockImplementationOnce(async () => {
      await revokeSession(payload, active)
      return principal
    })
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(provider.calls).toMatchObject({ directory: 0, credentials: 0 })
  })

  it('ignores a delayed suspension after a second owner has renewed the session', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue(principal)
    provider.account.suspended = true
    const network = globalThis.fetch
    let renewal
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(request)
      if (request.url.includes('/users/') && provider.account.suspended) {
        provider.account.suspended = false
        vi.advanceTimersByTime(10_000)
        mockAbortTimeout()
        const takeover = approvedStaff(Object.create(payload) as Payload, active)
        await vi.advanceTimersByTimeAsync(10_000)
        renewal = await takeover
      }
      return response
    })
    const result = await approvedStaff(payload, active)
    expect(renewal).toMatchObject(staff)
    expect(result).toEqual(renewal)
    expect(await approvedStaff(payload, active)).toEqual(renewal)
    expect(await workspaceRevision(payload, subject)).toBeUndefined()
    expect(provider.calls.credentials).toBe(4)
  })

  it('lets a peer reuse the same decision just before the takeover deadline', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    mockAbortTimeout()
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue(principal)
    const network = globalThis.fetch
    let remote: ReturnType<typeof approvedStaff> | undefined
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (!remote && request.url.includes('/users/')) {
        vi.advanceTimersByTime(9_999)
        remote = approvedStaff(Object.create(payload) as Payload, active)
        await vi.advanceTimersByTimeAsync(0)
      }
      return network(request)
    })
    const grant = await approvedStaff(payload, active)
    expect(grant).toMatchObject(staff)
    await vi.advanceTimersByTimeAsync(100)
    expect(await remote).toEqual(grant)
    expect(provider.calls.credentials).toBe(2)
  })

  it('rejects a suspended result when the owner has been inactive for the full cookie lifetime', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue({ ...principal, capabilities: ['inquiry-retention'] })
    provider.account.suspended = true
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(request)
      if (request.url.includes('/users/')) vi.advanceTimersByTime(400 * 86_400_000)
      return response
    })
    expect(await approvedStaff(payload, active)).toBeNull()
    expect(await workspaceRevision(payload, subject)).toBeUndefined()
    expect(payload.update).not.toHaveBeenCalled()
    expect(provider.calls.credentials).toBe(2)
  })

  it('revokes other approvals after a timely suspension when a group stalls until the recheck deadline', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    mockAbortTimeout()
    const active = binding()
    const younger = { ...active, sessionId: randomUUID() }
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(60_000)
    await approveSession(payload, younger, staff, Date.now())
    vi.advanceTimersByTime(1_740_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue({ ...principal, capabilities: ['inquiry-retention'] })
    provider.account.archived = true
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    const unrelated = { ...active, subject: randomUUID(), sessionId: randomUUID() }
    stallMembershipCheck(async () => {
      vi.setSystemTime(Date.now() + 1)
      staffLookup.mockResolvedValueOnce({ ...principal, id: 31, supabaseUserId: unrelated.subject })
      await approveSession(payload, unrelated, { ...staff, staffId: 31 }, Date.now())
    })
    const result = vi.fn()
    void approvedStaff(payload, active).then(result)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(result).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toHaveBeenCalledExactlyOnceWith(null)
    expect(await approvedStaff(payload, unrelated)).toMatchObject({ staffId: 31 })
    expect(await approvedStaff(payload, younger)).toBeNull()
    expect(payload.update).not.toHaveBeenCalled()
    expect(provider.calls.credentials).toBe(2)
  })

  it('requires the fresh Preview request identity on renewal and ends the session on confirmed suspension', async () => {
    provider = await workspaceProvider(subject, email, 'preview')
    provider.install()
    const headers = new Headers({ host: new URL(provider.origin).host })
    const current = { id: staff.staffId, role: staff.role, supabaseUserId: subject, email }
    const active = {
      subject,
      sessionId,
      identity: { id: provider.googleId, email },
      config: workspaceConfiguration(headers)!,
    }
    staffLookup.mockResolvedValue(current)
    await approveSession(payload, active, staff, Date.now())
    const user = actualUser()
    const read = workspaceApproval(payload, headers)!
    vi.advanceTimersByTime(1_800_000)
    const workload = await provider.rotateWorkloadIdentity()
    vi.stubEnv('VERCEL_OIDC_TOKEN', workload)
    const requestWithoutIdentity = read(user, sessionId)
    headers.set('x-vercel-oidc-token', workload)
    expect(await requestWithoutIdentity).toBeNull()
    expect(provider.calls.credentials).toBe(0)
    expect(await read(user, sessionId)).toMatchObject(staff)
    vi.advanceTimersByTime(1_800_001)
    headers.set('x-vercel-oidc-token', await provider.rotateWorkloadIdentity())
    provider.account.suspended = true
    expect(await read(user, sessionId)).toBeNull()
    provider.account.suspended = false
    expect(await read(user, sessionId)).toBeNull()
    expect(provider.calls.credentials).toBe(4)
    expect(payload.update).not.toHaveBeenCalled()
  })

  it('keeps waiting work bounded to two private reads per concurrent request plus one shared check', async () => {
    const active = binding()
    await approveSession(payload, active, staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    await provider.rotateWorkloadIdentity()
    staffLookup.mockResolvedValue(principal)
    const find = vi.spyOn(payload, 'find')
    const results = await Promise.all(Array.from({ length: 20 }, () => approvedStaff(payload, active)))
    expect(results).toHaveLength(20)
    for (const result of results) expect(result).toMatchObject({ ...staff, sessionId })
    expect(provider.calls).toMatchObject({ directory: 5, credentials: 2 })
    expect(find.mock.calls.filter(([input]) => input.collection === 'payload-kv').length).toBeLessThanOrEqual(50)
    expect(find.mock.calls.some(([input]) => JSON.stringify(input.where).includes(':capabilities:'))).toBe(false)
  })
  it('discards inactive proof after the cookie lifetime without dropping an active older record or a revocation', async () => {
    const now = Date.now()
    const initial = binding()
    const retained = { ...initial, subject: randomUUID() }
    const other = { ...initial, subject: randomUUID() }
    staffLookup.mockResolvedValueOnce({ id: staff.staffId, role: staff.role, supabaseUserId: subject, email })
    await revokeWorkspaceAccess(payload, initial, staff, 'suspended')
    const revision = await workspaceRevision(payload, subject)
    expect(revision).toBeDefined()
    staffLookup.mockResolvedValue({ ...principal, supabaseUserId: retained.subject })
    for (let index = 0; index < 9; index++) {
      await approveSession(payload, { ...retained, sessionId: randomUUID() }, staff, now)
    }
    await approveSession(payload, retained, staff, now)
    staffLookup.mockResolvedValue({ ...principal, supabaseUserId: other.subject })
    await approveSession(payload, other, staff, now - 1_799_999)
    staffLookup.mockClear()
    vi.advanceTimersByTime(400 * 86_400_000 - 1_799_999)
    await provider.rotateWorkloadIdentity()
    expect(await approvedStaff(payload, other)).toBeNull()
    expect(provider.calls.directory).toBe(0)
    expect(staffLookup).not.toHaveBeenCalled()
    staffLookup.mockResolvedValue({ ...principal, supabaseUserId: retained.subject })
    await approveSession(payload, { ...retained, sessionId: randomUUID() }, staff, Date.now())
    expect(await approvedStaff(payload, retained)).toMatchObject(staff)
    expect(await workspaceRevision(payload, subject)).toEqual(revision)
    expect([...records.values()].filter(({ data }) => 'staffId' in data)).toHaveLength(11)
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
  it('propagates a safe service failure when the recheck cannot read the principal', async () => {
    await approveSession(payload, binding(), staff, Date.now())
    vi.advanceTimersByTime(1_800_000)
    const sensitive = Object.assign(new Error(email), { parameters: [subject], cause: new Error(provider.googleId) })
    staffLookup.mockRejectedValue(sensitive)
    const user = actualUser()
    for (const approve of [
      workspaceApproval(payload, localHeaders)!,
      (user: User, id: string) => approveHoldingStaff(user, id, localHeaders),
    ]) {
      const error = await approve(user, sessionId).catch((failure: unknown) => failure)
      expect(error).toBeInstanceOf(Error)
      expect(error).not.toBe(sensitive)
      expect(error).not.toHaveProperty('cause')
      expect(error).not.toHaveProperty('parameters')
      expect(error).toMatchObject({ message: 'Workspace approval unavailable' })
    }
    expect(holding.lookup).not.toHaveBeenCalled()
    expect(provider.calls.credentials).toBe(0)
  })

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
    expect(await approveHoldingStaff(user, sessionId)).toBeNull()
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
