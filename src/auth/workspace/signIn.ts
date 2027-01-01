import type { Payload } from 'payload'
import { readGrantVersions } from '@/auth/actions/protocol/storage'
import { resolvePrincipalBinding } from '@/auth/utilities/principalBinding'
import { verifySession } from '@/auth/utilities/sessionAuthentication'
import { createVerificationClient, revokePendingSession } from '@/auth/utilities/supaBaseServer'
import { candidateGoogleIdentity, confirmsWorkspaceIdentity } from './access'
import {
  approveSession,
  consumeChallenge,
  revokeSession,
  revokeWorkspaceAccess,
  workspaceRevision,
  type WorkspaceSession,
} from './approvals'
import type { WorkspaceConfiguration } from './configuration'
import { readWorkspaceEligibility } from './directory'
import { workspaceDecision } from './eligibility'
import { googleIdentity } from './identity'
import { readChallenge } from './nonce'
import { provisionStaff } from './provisioning'
import type { StaffTrial } from './staffRelease'

export async function signInWithWorkspace(
  payload: Payload,
  config: WorkspaceConfiguration,
  cookie: string | undefined,
  credential: string,
  requestSignal: AbortSignal,
  workloadToken: string | null,
  trial?: StaffTrial,
) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(20000)])
  const challenge = readChallenge(cookie, payload.secret, config.clientId)
  if (!challenge) return false
  const identity = await googleIdentity(credential, config.clientId, challenge.nonce)
  if (!identity) return false
  signal.throwIfAborted()
  const id = await consumeChallenge(payload, challenge)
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
    const revision = await workspaceRevision(payload, verified.subject)
    const principal = await resolvePrincipalBinding(payload, verified.subject, identity.email)
    if (!principal) return false
    if (
      trial &&
      (trial.subject !== verified.subject ||
        current.app_metadata.user_type !== 'platform' ||
        principal.kind !== 'existing' ||
        principal.id !== trial.id ||
        principal.role !== 'admin')
    )
      return false
    const binding = { subject: verified.subject, sessionId: verified.sessionId, identity, config, revision }
    const evidence = await readWorkspaceEligibility(config, identity, { requestSignal: signal, workloadToken })
    const checkedAt = Date.now()
    const decision = workspaceDecision(evidence, payload.logger)
    if (trial && (typeof decision === 'string' || decision.role !== 'admin' || checkedAt >= trial.expiresAt))
      return false
    if (decision === 'denied') return false
    if (typeof decision === 'string') {
      if (principal.kind !== 'existing') return false
      const grants = decision === 'removed' ? await readGrantVersions(payload, principal.id) : undefined
      if (confirmsWorkspaceIdentity(await readUser(), identity))
        await revokeWorkspaceAccess(
          payload,
          { ...binding, grants },
          { staffId: principal.id, role: principal.role },
          decision,
        )
      return false
    }
    const observedRole = principal.kind === 'existing' ? principal.role : decision.role
    const staff =
      principal.kind === 'existing' && current.app_metadata.user_type === 'platform'
        ? principal
        : await provisionStaff(payload, {
            subject: verified.subject,
            identity,
            role: observedRole,
            expectedStaffId: principal.kind === 'existing' ? principal.id : undefined,
            readUser,
            signal,
          })
    if (!staff || !confirmsWorkspaceIdentity(await readUser(), identity)) return false
    const confirmed = await resolvePrincipalBinding(payload, verified.subject, identity.email)
    if (confirmed?.kind !== 'existing' || confirmed.id !== staff.id) return false
    if (
      confirmed.role !== observedRole &&
      (await workspaceRevision(payload, verified.subject))?.version === revision?.version
    )
      return false
    signal.throwIfAborted()
    const observed = { staffId: staff.id, role: observedRole }
    session = binding
    if (!(await approveSession(payload, binding, observed, { id, checkedAt, ...decision }))) return false
    if (trial && Date.now() >= trial.expiresAt) return false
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
