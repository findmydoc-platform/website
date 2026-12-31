import type { Payload } from 'payload'
import { resolvePrincipalBinding } from '@/auth/utilities/principalBinding'
import { verifySession } from '@/auth/utilities/sessionAuthentication'
import { createVerificationClient, revokePendingSession } from '@/auth/utilities/supaBaseServer'
import { candidateGoogleIdentity, confirmsWorkspaceIdentity } from './access'
import { approveSession, consumeChallenge, revokeSession, type WorkspaceSession } from './approvals'
import type { WorkspaceConfiguration } from './configuration'
import { readWorkspaceRoles } from './directory'
import { googleIdentity } from './identity'
import { readChallenge } from './nonce'
import { provisionStaff } from './provisioning'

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
    const readUser = async () => {
      const current = await pending.auth.getUser(token)
      return current.error || current.data.user.id !== verified.subject ? null : current.data.user
    }
    const current = await readUser()
    if (!current) return false
    const linked = candidateGoogleIdentity(current)
    if (!linked || linked.id !== identity.id || linked.email !== identity.email) return false
    const principal = await resolvePrincipalBinding(payload, verified.subject, identity.email)
    if (!principal) return false
    const roles = await readWorkspaceRoles(config, identity, signal, workloadToken)
    if (roles?.length !== 1) return false
    const role = roles[0]!
    if (principal.kind === 'existing' && principal.role !== role) return false
    const checkedAt = Date.now()
    const staff =
      principal.kind === 'existing' && current.app_metadata.user_type === 'platform'
        ? principal
        : await provisionStaff(payload, {
            subject: verified.subject,
            identity,
            role,
            expectedStaffId: principal.kind === 'existing' ? principal.id : undefined,
            readUser,
            signal,
          })
    if (!staff || !confirmsWorkspaceIdentity(await readUser(), identity)) return false
    const confirmed = await resolvePrincipalBinding(payload, verified.subject, identity.email)
    if (confirmed?.kind !== 'existing' || confirmed.id !== staff.id || confirmed.role !== role) return false
    signal.throwIfAborted()
    const binding = { subject: verified.subject, sessionId: verified.sessionId, identity, config }
    session = binding
    await approveSession(payload, binding, { staffId: staff.id, role: staff.role }, checkedAt)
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
