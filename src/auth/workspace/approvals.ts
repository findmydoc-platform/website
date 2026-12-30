import { createHmac, timingSafeEqual } from 'node:crypto'
import { createLocalReq, type Payload } from 'payload'
import { z } from 'zod'

import { bindProtocolStorage } from '@/auth/actions/protocol/storage'
import { workspaceRuntime, workspaceRoles, type WorkspaceConfiguration } from './configuration'
import type { GoogleIdentity } from './identity'

const lifetime = 30 * 60 * 1000
function namespace(kind: 'session' | 'challenge') {
  const target = workspaceRuntime()
  if (!target) throw new Error('Workspace storage unavailable')
  return 'auth-workspace:v1:' + target.environment + ':' + kind + ':'
}
const expiry = z.object({ expiresAt: z.number().int().positive() })
const record = expiry
  .extend({
    staffId: z.number().int().positive(),
    role: z.enum(workspaceRoles),
    proof: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
export type WorkspaceStaff = Pick<z.infer<typeof record>, 'staffId' | 'role'>
export type WorkspaceGrant = WorkspaceStaff & { sessionId: string; expiresAt: number }
export type WorkspaceSession = { subject: string; sessionId: string }
type Binding = WorkspaceSession & { identity: GoogleIdentity; config: WorkspaceConfiguration }

function digest(payload: Payload, ...input: unknown[]) {
  if (!payload.secret) throw new Error('Workspace storage unavailable')
  return createHmac('sha256', payload.secret).update(JSON.stringify(input)).digest('hex')
}

function key(payload: Payload, session: WorkspaceSession) {
  const sessions = namespace('session')
  return sessions + digest(payload, sessions, session.subject, session.sessionId)
}

function proof(payload: Payload, binding: Binding, staff: WorkspaceStaff, expiresAt: number) {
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
  )
}

async function storage(payload: Payload, namespace: string) {
  return bindProtocolStorage(await createLocalReq({}, payload), namespace)
}

async function sweep(store: ReturnType<typeof bindProtocolStorage>) {
  for (const entry of await store.oldest(8)) {
    const state = expiry.safeParse(entry.data)
    if (state.success && state.data.expiresAt <= Date.now()) await store.remove(entry.id)
  }
}

function challengeKey(payload: Payload, nonce: string) {
  const challenges = namespace('challenge')
  return challenges + digest(payload, challenges, nonce)
}

export async function challengeConsumed(payload: Payload, nonce: string) {
  const nonces = await storage(payload, namespace('challenge'))
  return Boolean(await nonces.read(challengeKey(payload, nonce)))
}

export async function consumeChallenge(
  payload: Payload,
  challenge: { nonce: string; expiresAt: number; retainUntil: number },
) {
  const nonces = await storage(payload, namespace('challenge'))
  await sweep(nonces)
  if (challenge.expiresAt <= Date.now()) throw new Error('Workspace challenge expired')
  await nonces.append(challengeKey(payload, challenge.nonce), { expiresAt: challenge.retainUntil })
}

export async function approveSession(payload: Payload, binding: Binding, staff: WorkspaceStaff, checkedAt: number) {
  const approvals = await storage(payload, namespace('session'))
  await sweep(approvals)
  const expiresAt = checkedAt + lifetime
  if (checkedAt > Date.now() || expiresAt <= Date.now()) throw new Error('Workspace approval expired')
  await approvals.append(key(payload, binding), {
    staffId: staff.staffId,
    role: staff.role,
    expiresAt,
    proof: proof(payload, binding, staff, expiresAt),
  })
}

export async function approvedStaff(payload: Payload, binding: Binding): Promise<WorkspaceGrant | null> {
  const approvals = await storage(payload, namespace('session'))
  const entry = await approvals.read(key(payload, binding))
  const parsed = record.safeParse(entry?.data)
  if (!parsed.success) return null
  const value = parsed.data
  const remaining = value.expiresAt - Date.now()
  if (remaining <= 0 || remaining > lifetime) return null
  const expected = proof(payload, binding, value, value.expiresAt)
  if (!timingSafeEqual(Buffer.from(value.proof), Buffer.from(expected))) return null
  return { staffId: value.staffId, role: value.role, sessionId: binding.sessionId, expiresAt: value.expiresAt }
}

export async function revokeSession(payload: Payload, session: WorkspaceSession) {
  const approvals = await storage(payload, namespace('session'))
  const entry = await approvals.read(key(payload, session))
  if (entry) await approvals.remove(entry.id)
}
