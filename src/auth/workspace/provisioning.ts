import type { User } from '@supabase/supabase-js'
import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { resolvePrincipalBinding } from '@/auth/utilities/principalBinding'
import { withPrincipalBinding } from '@/auth/utilities/principalReservation'
import { createAdminClient } from '@/auth/utilities/supaBaseServer'
import { candidateGoogleIdentity, confirmsWorkspaceIdentity } from './access'
import type { WorkspaceRole } from './configuration'
import type { GoogleIdentity } from './identity'

async function classifyGoogleAccount(
  subject: string,
  identity: GoogleIdentity,
  readUser: () => Promise<User | null>,
  signal: AbortSignal,
) {
  const current = await readUser()
  if (!current) return false
  const linked = candidateGoogleIdentity(current)
  if (linked?.id !== identity.id || linked.email !== identity.email) return false
  if (current.app_metadata.user_type === 'platform') return true

  const admin = await createAdminClient(signal)
  signal.throwIfAborted()
  const { data, error } = await admin.auth.admin.updateUserById(subject, { app_metadata: { user_type: 'platform' } })
  if (error || data.user?.id !== subject || !confirmsWorkspaceIdentity(data.user, identity)) return false
  return confirmsWorkspaceIdentity(await readUser(), identity)
}

type Candidate = {
  subject: string
  identity: GoogleIdentity
  role: WorkspaceRole
  expectedStaffId?: number
  readUser: () => Promise<User | null>
  signal: AbortSignal
}

async function ensureStaff(
  req: PayloadRequest,
  { subject, identity, role, expectedStaffId, readUser, signal }: Candidate,
  check: () => Promise<void>,
) {
  const { email } = identity
  const before = await resolvePrincipalBinding(req.payload, subject, email, req)
  if (!before || (before.kind === 'existing' && before.role !== role)) return null
  if (expectedStaffId !== undefined && (before.kind !== 'existing' || before.id !== expectedStaffId)) return null
  await check()
  if (!(await classifyGoogleAccount(subject, identity, readUser, signal))) return null
  signal.throwIfAborted()
  if (before.kind === 'existing') return before
  const created = await req.payload.create({
    req,
    collection: 'platformStaff',
    overrideAccess: true,
    context: { trustedPlatformStaffOps: true },
    data: { supabaseUserId: subject, email, role, capabilities: [] },
  })
  const after = await resolvePrincipalBinding(req.payload, subject, email, req)
  if (after?.kind !== 'existing' || after.id !== created.id || after.role !== role || created.capabilities?.length)
    return null
  return after
}

export async function provisionStaff(payload: Payload, candidate: Candidate) {
  const owner = await createLocalReq({}, payload)
  if (!(await initTransaction(owner))) return null
  try {
    const transactionID = await owner.transactionID
    if (!transactionID) throw new Error('Missing principal transaction.')
    const req = await createLocalReq({ req: { transactionID: Promise.resolve(transactionID) } }, payload)
    const staff = await withPrincipalBinding(req, candidate.subject, candidate.identity.email, (check) =>
      ensureStaff(req, candidate, check),
    )
    candidate.signal.throwIfAborted()
    if (!staff) return null
    await commitTransaction(owner)
    return staff
  } finally {
    if (owner.transactionID != null) await killTransaction(owner)
  }
}
