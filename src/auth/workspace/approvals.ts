import { createHmac, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { isDeepStrictEqual } from 'node:util'
import { DEFAULT_COOKIE_OPTIONS } from '@supabase/ssr'
import { createLocalReq, type Payload, type PayloadRequest } from 'payload'
import { z } from 'zod'

import {
  bindProtocolStorage,
  changeWorkspaceSession,
  grantVersions,
  lockStaffGrants,
  readGrantVersions,
} from '@/auth/actions/protocol/storage'
import { resolvePrincipalBinding } from '@/auth/utilities/principalBinding'
import { workspaceRoles, type WorkspaceConfiguration } from './configuration'
import { readWorkspaceEligibility } from './directory'
import { workspaceDecision } from './eligibility'
import type { GoogleIdentity } from './identity'
import { workspaceStorageScope } from './storageScope'
import { directoryTimeoutMs } from './timing'

const lifetime = 30 * 60 * 1000
const takeoverLeaseMs = directoryTimeoutMs
const inactivity = z.number().int().positive().parse(DEFAULT_COOKIE_OPTIONS.maxAge) * 1000
const expiry = z.object({ expiresAt: z.number().int().positive() })
const check = expiry.extend({ takeoverAt: z.number().int().positive().optional() })
const signature = z.string().regex(/^[a-f0-9]{64}$/)
const version = z.number().int().positive()
const confirmation = z.strictObject({ id: version })
const revocation = z.strictObject({
  role: z.enum(workspaceRoles).optional(),
  transition: z.strictObject({ proof: signature, generation: version.optional() }).optional(),
  removal: signature.optional(),
  grants: grantVersions.optional(),
  suspension: signature.optional(),
  suspendedFrom: version.optional(),
  resumedFrom: version.optional(),
  revision: version.optional(),
})
const record = expiry
  .extend({
    staffId: z.number().int().positive(),
    role: z.enum(workspaceRoles),
    proof: signature,
  })
  .strict()
export type WorkspaceStaff = Pick<z.infer<typeof record>, 'staffId' | 'role'>
export type WorkspaceGrant = WorkspaceStaff & { sessionId: string; expiresAt: number }
export type WorkspaceSession = { subject: string; sessionId: string }
type Binding = WorkspaceSession & { identity: GoogleIdentity; config: WorkspaceConfiguration }
type Revision = { version: number; generation?: number }
type PendingBinding = Binding & { revision?: Revision; grants?: z.infer<typeof grantVersions> }
type Confirmation = { id: number; role: WorkspaceStaff['role']; checkedAt: number }
type Approval = { id: number; grant: WorkspaceGrant; revision?: Revision }
const pendingChecks = new WeakMap<Payload, Map<string, Promise<void>>>()

function digest(payload: Payload, ...input: unknown[]) {
  if (!payload.secret) throw new Error('Workspace storage unavailable')
  return createHmac('sha256', payload.secret).update(JSON.stringify(input)).digest('hex')
}

function key(payload: Payload, session: WorkspaceSession) {
  const sessions = workspaceStorageScope().session
  return sessions + digest(payload, sessions, session.subject, session.sessionId)
}

function revocationKey(payload: Payload, subject: string) {
  const sessions = workspaceStorageScope().session
  return sessions + 'revoked:' + digest(payload, sessions, subject)
}

function proof(payload: Payload, binding: Binding, staff: WorkspaceStaff, expiresAt: number, revision?: number) {
  return digest(
    payload,
    'staff-workspace:v1',
    key(payload, binding),
    binding.config,
    binding.identity.id,
    binding.identity.email,
    staff.staffId,
    staff.role,
    expiresAt,
    ...(revision === undefined ? [] : [revision]),
  )
}

async function storage(payload: Payload, namespace: string) {
  return bindProtocolStorage(await createLocalReq({}, payload), namespace)
}

type Store = ReturnType<typeof bindProtocolStorage>
type Marker = NonNullable<ReturnType<typeof decodeMarker>>

function changeSession<Result>(
  payload: Payload,
  session: WorkspaceSession,
  operation: (store: Store, req: PayloadRequest) => Promise<Result>,
) {
  return changeWorkspaceSession(payload, digest(payload, 'writer', session.subject), operation)
}

async function sweep(store: ReturnType<typeof bindProtocolStorage>) {
  for (const entry of await store.oldest(8)) {
    const state = expiry.safeParse(entry.data)
    if (state.success && state.data.expiresAt <= Date.now()) await store.remove(entry.id)
  }
}

async function discardInactiveSessions(payload: Payload) {
  const sessions = workspaceStorageScope().session
  await sweep(await storage(payload, sessions + 'check:'))
  const approvals = await storage(payload, sessions)
  const cutoff = Date.now() - inactivity + lifetime
  let removed = 0
  let afterId: number | undefined
  for (;;) {
    const entries = await approvals.oldest(8, afterId)
    for (const entry of entries) {
      afterId = entry.id
      const state = record.safeParse(entry.data)
      if (!state.success) continue
      if (state.data.expiresAt > cutoff + lifetime) return
      if (state.data.expiresAt > cutoff) continue
      await approvals.remove(entry.id)
      if (++removed === 8) return
    }
    if (entries.length < 8) return
  }
}

function challengeKey(payload: Payload, nonce: string) {
  const challenges = workspaceStorageScope().challenge
  return challenges + digest(payload, challenges, nonce)
}

export async function challengeConsumed(payload: Payload, nonce: string) {
  const nonces = await storage(payload, workspaceStorageScope().challenge)
  return Boolean(await nonces.read(challengeKey(payload, nonce)))
}

export async function consumeChallenge(
  payload: Payload,
  challenge: { nonce: string; expiresAt: number; retainUntil: number },
) {
  const nonces = await storage(payload, workspaceStorageScope().challenge)
  await sweep(nonces)
  if (challenge.expiresAt <= Date.now()) throw new Error('Workspace challenge expired')
  return (await nonces.append(challengeKey(payload, challenge.nonce), { expiresAt: challenge.retainUntil })).id
}

export async function workspaceRevision(payload: Payload, subject: string) {
  const approvals = await storage(payload, workspaceStorageScope().session)
  return decodeMarker(await approvals.read(revocationKey(payload, subject)))?.revision
}

function decodeMarker(entry: Awaited<ReturnType<Store['read']>> | undefined) {
  if (!entry) return
  const { role, transition, removal, grants, suspension, suspendedFrom, resumedFrom, revision } = revocation.parse(
    entry.data,
  )
  const version = revision ?? entry.id
  return {
    id: entry.id,
    key: entry.key,
    role,
    transition,
    removal,
    grants,
    suspension,
    resumedFrom,
    revision: { version, generation: suspension ? suspendedFrom : transition ? transition.generation : version },
  }
}

export async function approveSession(
  payload: Payload,
  binding: PendingBinding,
  observed: WorkspaceStaff,
  check: Confirmation,
) {
  await discardInactiveSessions(payload)
  return changeSession(payload, binding, (store, req) => confirmAccess(store, req, binding, observed, check))
}

async function confirmAccess(
  store: Store,
  req: PayloadRequest,
  binding: PendingBinding,
  observed: WorkspaceStaff,
  { id, role, checkedAt }: Confirmation,
  previousId?: number,
) {
  const { payload } = req
  const expiresAt = checkedAt + lifetime
  if (checkedAt > Date.now() || expiresAt <= Date.now()) throw new Error('Workspace approval expired')
  const revoked = revocationKey(payload, binding.subject)
  const confirmed = workspaceStorageScope().session + 'confirmed:' + digest(payload, binding.subject)
  const entries = await store.readKeys([revoked, confirmed])
  const marker = decodeMarker(entries.find((entry) => entry.key === revoked))
  const last = entries.find((entry) => entry.key === confirmed)
  const stale = last && confirmation.parse(last.data).id >= id
  const expected = binding.revision?.version
  const delayed = marker?.revision.version !== expected
  const current =
    marker?.resumedFrom && marker.resumedFrom === expected
      ? observed
      : checkedStaff(payload, binding, observed, marker, marker?.transition?.proof)
  if (!current) return false
  const changing = current.role !== role
  if (changing && stale) return false
  if (!(await applyStaffAccess(req, binding, current, marker, role))) return false
  const staff = { staffId: observed.staffId, role }
  let revision = marker?.revision.version
  if (marker?.removal || marker?.suspension) {
    await store.remove(marker.id)
    revision = (await store.append(revoked, changing ? {} : { resumedFrom: revision })).id
  } else if (changing) {
    const generation = marker?.revision.generation
    const transition = { generation, proof: staffProof(payload, binding, staff, generation).period }
    if (marker) await store.remove(marker.id)
    revision = (await store.append(revoked, { role, transition })).id
  }
  if (previousId) await store.remove(previousId)
  if (!previousId || !delayed)
    await store.append(key(payload, binding), {
      ...staff,
      expiresAt,
      proof: proof(payload, binding, staff, expiresAt, revision),
    })
  if (!stale) {
    if (last) await store.remove(last.id)
    await store.append(confirmed, { id })
  }
  return true
}

async function readApproval(approvals: Store, payload: Payload, binding: Binding, original?: Approval) {
  const sessionKey = key(payload, binding)
  const revoked = revocationKey(payload, binding.subject)
  const entries = await approvals.readKeys([sessionKey, revoked])
  const entry = entries.find((candidate) => candidate.key === sessionKey)
  if (!entry) return null
  const revision = original
    ? original.revision
    : decodeMarker(entries.find((candidate) => candidate.key === revoked))?.revision
  const parsed = record.safeParse(entry.data)
  if (!parsed.success) return null
  const value = parsed.data
  const remaining = value.expiresAt - Date.now()
  if (remaining > lifetime || remaining <= lifetime - inactivity) return null
  const expected = proof(payload, binding, value, value.expiresAt, revision?.version)
  if (!timingSafeEqual(Buffer.from(value.proof), Buffer.from(expected))) return null
  const grant = { staffId: value.staffId, role: value.role, sessionId: binding.sessionId, expiresAt: value.expiresAt }
  return { id: entry.id, grant, revision }
}

async function boundStaff(payload: Payload, binding: Binding, grant: WorkspaceStaff, req?: PayloadRequest) {
  const staff = await resolvePrincipalBinding(payload, binding.subject, binding.identity.email, req)
  return staff?.kind === 'existing' && staff.id === grant.staffId && staff.role === grant.role ? staff : null
}

function staffProof(payload: Payload, binding: Binding, grant: WorkspaceStaff, generation?: number) {
  const removal = digest(
    payload,
    revocationKey(payload, binding.subject),
    binding.identity.id,
    binding.identity.email,
    grant.staffId,
  )
  const period = digest(payload, 'suspended', removal, binding.config, grant.role, generation)
  return { removal, period }
}

function checkedStaff(
  payload: Payload,
  binding: PendingBinding,
  observed: WorkspaceStaff,
  marker: Marker | undefined,
  evidence: string | undefined,
) {
  if (marker?.revision.version === binding.revision?.version) return observed
  const current = { staffId: observed.staffId, role: marker?.role ?? observed.role }
  const expected = staffProof(payload, binding, current, binding.revision?.generation)
  return evidence === expected.period ? current : null
}

function requirePendingMatch(marker: Marker, proof: ReturnType<typeof staffProof>) {
  if (marker.removal !== proof.removal || (marker.suspension && marker.suspension !== proof.period))
    throw new Error('Pending Workspace removal mismatch')
}

async function applyStaffAccess(
  req: PayloadRequest,
  binding: Binding,
  observed: WorkspaceStaff,
  marker: Marker | undefined,
  role = observed.role,
) {
  if (marker?.removal)
    requirePendingMatch(marker, staffProof(req.payload, binding, observed, marker.revision.generation))
  const changed = role !== observed.role
  if (!changed && !marker?.removal) return Boolean(await boundStaff(req.payload, binding, observed, req))
  const versions = await lockStaffGrants(req, observed.staffId)
  const staff = await boundStaff(req.payload, binding, observed, req)
  if (!staff) {
    if (marker?.removal) throw new Error('Workspace staff unavailable')
    return false
  }
  const held = staff.capabilities ?? []
  const clear = changed && role !== 'admin'
  const capabilities = clear
    ? []
    : held.filter((right) => !marker?.removal || versions[right] !== marker.grants?.[right])
  const updateGrants = clear || capabilities.length !== held.length
  if (!changed && !updateGrants) return true
  const saved = await req.payload.update({
    collection: 'platformStaff',
    id: observed.staffId,
    data: { ...(changed && { role }), ...(updateGrants && { capabilities }) },
    context: { trustedPlatformStaffOps: true },
    overrideAccess: true,
    depth: 0,
    req,
  })
  if (
    saved.id !== observed.staffId ||
    saved.role !== role ||
    !isDeepStrictEqual(saved.capabilities ?? [], capabilities)
  )
    throw new Error('Workspace staff update failed')
  return true
}

async function revokeStaff(
  store: Store,
  req: PayloadRequest,
  binding: PendingBinding,
  grant: WorkspaceStaff,
  reason: 'suspended' | 'removed' | 'ambiguous' | 'trial-mismatch',
) {
  const { revision } = binding
  const key = revocationKey(req.payload, binding.subject)
  const marker = decodeMarker(await store.read(key))
  const suspendedFrom = revision?.generation
  const current = checkedStaff(req.payload, binding, grant, marker, marker?.suspension ?? marker?.transition?.proof)
  if (!current) return
  const proof = staffProof(req.payload, binding, current, suspendedFrom)
  if (marker?.removal) requirePendingMatch(marker, proof)
  const mergingRemovals = reason === 'removed' && marker?.removal
  const latest = mergingRemovals ? await lockStaffGrants(req, grant.staffId) : null
  const staff = await boundStaff(req.payload, binding, current, req)
  if (!staff) return
  const held = staff.capabilities ?? []
  const previous = marker?.grants
  const grants = { ...binding.grants }
  if (latest) {
    for (const [right, version] of Object.entries(latest)) {
      if (previous?.[right] === version) grants[right] = version
    }
  }
  const clear = reason === 'removed' && held.length > 0
  const pending = {
    role: current.role,
    suspension: proof.period,
    suspendedFrom,
    removal: clear ? proof.removal : marker?.removal,
    grants: clear ? grants : previous,
  }
  if (marker) await store.remove(marker.id)
  await store.append(key, pending)
  return clear ? { suspension: proof.period, staff: current } : undefined
}

async function clearRevokedCapabilities(
  payload: Payload,
  binding: Binding,
  pending: Awaited<ReturnType<typeof revokeStaff>>,
) {
  if (pending === undefined) return
  await changeSession(payload, binding, async (store, req) => {
    const marker = decodeMarker(await store.read(revocationKey(payload, binding.subject)))
    if (!marker?.removal || marker.suspension !== pending.suspension) return
    await applyStaffAccess(req, binding, pending.staff, marker)
    await store.remove(marker.id)
    await store.append(marker.key, {
      role: marker.role,
      suspension: marker.suspension,
      suspendedFrom: marker.revision.generation,
      revision: marker.revision.version,
    })
  })
}

export async function revokeWorkspaceAccess(
  payload: Payload,
  binding: PendingBinding,
  staff: WorkspaceStaff,
  reason: 'suspended' | 'removed' | 'ambiguous' | 'trial-mismatch',
) {
  const pending = await changeSession(payload, binding, (store, req) => revokeStaff(store, req, binding, staff, reason))
  await clearRevokedCapabilities(payload, binding, pending)
}

async function recheck(
  payload: Payload,
  binding: Binding,
  previous: Approval,
  checkKey: string,
  workloadToken?: string | null,
) {
  const { grant } = previous
  if (!(await boundStaff(payload, binding, grant))) return
  const deadline = AbortSignal.timeout(directoryTimeoutMs)
  const claim = await changeSession(payload, binding, async (store) => {
    if ((await readApproval(store, payload, binding))?.id !== previous.id) return null
    const pending = await store.read(checkKey)
    if (pending) {
      const { takeoverAt, expiresAt } = check.parse(pending.data)
      if ((takeoverAt ?? expiresAt) > Date.now()) return 'waiting' as const
      await store.remove(pending.id)
    }
    const acquiredAt = Date.now()
    return store.append(checkKey, { takeoverAt: acquiredAt + takeoverLeaseMs, expiresAt: acquiredAt + inactivity })
  })
  if (!claim) return
  const approvals = await storage(payload, workspaceStorageScope().session)
  if (claim === 'waiting') {
    let interval = 50
    while (await approvals.read(checkKey)) {
      if (deadline.aborted) return
      await once(AbortSignal.any([deadline, AbortSignal.timeout(interval)]), 'abort')
      interval = Math.min(500, interval * 2)
    }
    return
  }
  try {
    const evidence = await readWorkspaceEligibility(binding.config, binding.identity, { deadline, workloadToken })
    const checkedAt = Date.now()
    const decision = workspaceDecision(evidence, payload.logger)
    if (decision === 'denied') return
    const grants = decision === 'removed' ? await readGrantVersions(payload, grant.staffId) : undefined
    const pending = await changeSession(payload, binding, async (store, req) => {
      const owner = await store.read(checkKey)
      if (owner?.id !== claim.id || expiry.parse(owner.data).expiresAt <= Date.now()) return
      if (typeof decision === 'string') {
        return revokeStaff(store, req, { ...binding, revision: previous.revision, grants }, grant, decision)
      }
      if ((await readApproval(store, payload, binding, previous))?.id !== previous.id) return
      await confirmAccess(
        store,
        req,
        { ...binding, revision: previous.revision },
        grant,
        { ...decision, checkedAt, id: claim.id },
        previous.id,
      )
    })
    await clearRevokedCapabilities(payload, binding, pending)
  } finally {
    await approvals.remove(claim.id)
  }
}

function shareRecheck(payload: Payload, binding: Binding, previous: Approval, workloadToken?: string | null) {
  const checkKey = workspaceStorageScope().session + 'check:' + digest(payload, key(payload, binding), previous.id)
  let checks = pendingChecks.get(payload)
  if (!checks) {
    checks = new Map()
    pendingChecks.set(payload, checks)
  }
  const pending = checks.get(checkKey)
  if (pending) return pending
  const result = recheck(payload, binding, previous, checkKey, workloadToken).finally(() => checks.delete(checkKey))
  checks.set(checkKey, result)
  return result
}

export async function approvedStaff(
  payload: Payload,
  binding: Binding,
  workloadToken?: string | null,
  trial = false,
): Promise<WorkspaceGrant | null> {
  const approvals = await storage(payload, workspaceStorageScope().session)
  const current = await readApproval(approvals, payload, binding)
  if (!current) return null
  if (current.grant.expiresAt > Date.now()) return current.grant
  if (trial) return null
  await shareRecheck(payload, binding, current, workloadToken)
  const latest = await readApproval(approvals, payload, binding)
  return latest && latest.grant.expiresAt > Date.now() ? latest.grant : null
}

export async function revokeSession(payload: Payload, session: WorkspaceSession) {
  await changeSession(payload, session, async (approvals) => {
    const entry = await approvals.read(key(payload, session))
    if (entry) await approvals.remove(entry.id)
  })
}
