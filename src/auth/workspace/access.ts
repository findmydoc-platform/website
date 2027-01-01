import type { User } from '@supabase/supabase-js'
import type { Payload } from 'payload'
import { isValidEmail, normalizeEmail } from '@/auth/utilities/emailNormalization'
import { isFindmydocPlatformEmail } from '@/auth/utilities/platformStaffEmailPolicy'
import type { GoogleIdentity } from './identity'
import { workspaceConfiguration } from './configuration'
import { staffLoginMethods } from './staffPolicy'
import type { WorkspaceGrant } from './approvals'

const grantedPrincipals = new WeakMap<object, Pick<WorkspaceGrant, 'sessionId' | 'expiresAt'>>()

export function bindWorkspacePrincipal(user: object, { sessionId, expiresAt }: WorkspaceGrant) {
  grantedPrincipals.set(user, { sessionId, expiresAt })
}

export function matchesPrincipalSession(user: object, sessionId: string, oauth: boolean) {
  const approval = grantedPrincipals.get(user)
  if (!oauth) return !approval
  return approval?.sessionId === sessionId && approval.expiresAt > Date.now()
}

export function linkedGoogleIdentity(user: User): GoogleIdentity | null {
  return user.app_metadata?.user_type === 'platform' ? candidateGoogleIdentity(user) : null
}

export function confirmsWorkspaceIdentity(user: User | null, identity: GoogleIdentity) {
  const linked = user && linkedGoogleIdentity(user)
  return linked?.id === identity.id && linked.email === identity.email
}

function isUnclassifiedGoogleAccount(user: User) {
  const metadata = user.app_metadata
  return (
    metadata?.provider === 'google' &&
    Array.isArray(metadata.providers) &&
    metadata.providers.length === 1 &&
    metadata.providers[0] === 'google' &&
    user.identities?.length === 1 &&
    !Object.hasOwn(metadata, 'user_type')
  )
}

export function candidateGoogleIdentity(user: User): GoogleIdentity | null {
  const email = normalizeEmail(user.email)
  if (
    (user.app_metadata?.user_type !== 'platform' && !isUnclassifiedGoogleAccount(user)) ||
    Object.hasOwn(user.app_metadata, 'onboarding_key') ||
    !user.id ||
    !user.email_confirmed_at ||
    !isValidEmail(email) ||
    !isFindmydocPlatformEmail(email)
  )
    return null
  const identities = user.identities?.filter((identity) => identity.provider === 'google')
  const google = identities?.[0]
  if (!google || identities?.length !== 1) return null
  const data = google.identity_data
  if (
    !google.id ||
    google.user_id !== user.id ||
    data?.sub !== google.id ||
    data.email_verified !== true ||
    normalizeEmail(data.email) !== email
  )
    return null
  return { id: google.id, email }
}

export async function resolveWorkspaceApproval(
  user: User,
  sessionId: string,
  loadPayload: () => Payload | Promise<Payload>,
  headers?: Headers,
) {
  const workloadToken = headers?.get('x-vercel-oidc-token')
  const identity = linkedGoogleIdentity(user)
  if (!headers || !workspaceConfiguration(headers) || !identity) return null
  const subject = user.id
  try {
    const [payload, { approvedStaff }] = await Promise.all([loadPayload(), import('./approvals')])
    const { google: config, trial } = await staffLoginMethods(payload, headers)
    if (!config || (trial && trial.subject !== subject)) return null
    const binding = { subject, sessionId, identity, config }
    const workspace = await approvedStaff(payload, binding, workloadToken, Boolean(trial))
    if (trial && (workspace?.staffId !== trial.id || workspace.role !== 'admin' || trial.expiresAt <= Date.now()))
      return null
    return workspace ? { payload, identity, workspace } : null
  } catch {
    throw new Error('Workspace approval unavailable')
  }
}

export function workspaceApproval(payload?: Payload, headers?: Headers) {
  if (!payload) return undefined
  return async (user: User, sessionId: string) =>
    (await resolveWorkspaceApproval(user, sessionId, () => payload, headers))?.workspace ?? null
}
