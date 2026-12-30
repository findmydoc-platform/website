import type { Payload } from 'payload'
import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { verifySession } from '@/auth/utilities/sessionAuthentication'
import { createVerificationClient, revokePendingSession } from '@/auth/utilities/supaBaseServer'
import { findUserBySupabaseId } from '@/auth/utilities/userLookup'
import { linkedGoogleIdentity } from './access'
import { approveSession, consumeChallenge, revokeSession, type WorkspaceSession } from './approvals'
import type { WorkspaceConfiguration } from './configuration'
import { checkWorkspaceRole } from './directory'
import { googleIdentity } from './identity'
import { readChallenge } from './nonce'

async function existingStaff(payload: Payload, subject: string, email: string) {
  const staff = await findUserBySupabaseId(payload, { userType: 'platform', supabaseUserId: subject, userEmail: email })
  if (!staff || staff.supabaseUserId !== subject || normalizeEmail(staff.email) !== email || !('role' in staff))
    return null
  return staff
}

export async function signInWithWorkspace(
  payload: Payload,
  config: WorkspaceConfiguration,
  cookie: string | undefined,
  credential: string,
  requestSignal: AbortSignal,
  workloadToken: string | null,
) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(20000)])
  const challenge = readChallenge(cookie, payload.secret, config.clientId)
  if (!challenge) return false
  const identity = await googleIdentity(credential, config.clientId, challenge.nonce)
  if (!identity) return false
  signal.throwIfAborted()
  await consumeChallenge(payload, challenge)
  const pending = createVerificationClient(signal)
  let session: WorkspaceSession | undefined
  let published = false
  const { data, error } = await pending.auth.signInWithIdToken({
    provider: 'google',
    token: credential,
    nonce: challenge.raw,
  })
  const token = data.session?.access_token
  if (!token) return false
  try {
    if (error || !data.user?.id) return false
    const verified = await verifySession(pending.auth, token, data.user.id)
    if (verified.status !== 'verified' || !verified.oauth) return false
    const current = await pending.auth.getUser(token)
    if (current.error || current.data.user.id !== verified.subject) return false
    const linked = linkedGoogleIdentity(current.data.user)
    if (!linked || linked.id !== identity.id || linked.email !== identity.email) return false
    const staff = await existingStaff(payload, verified.subject, identity.email)
    if (!staff) return false
    if (!(await checkWorkspaceRole(config, identity, staff.role, signal, workloadToken))) return false
    const checkedAt = Date.now()
    const binding = { subject: verified.subject, sessionId: verified.sessionId, identity, config }
    await approveSession(payload, binding, { staffId: staff.id, role: staff.role }, checkedAt)
    session = binding
    signal.throwIfAborted()
    published = await pending.commitSession()
    return published
  } finally {
    if (!published) {
      try {
        if (session) await revokeSession(payload, session)
      } finally {
        await revokePendingSession(token)
      }
    }
  }
}
