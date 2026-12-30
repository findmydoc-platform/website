import type { User } from '@supabase/supabase-js'
import { linkedGoogleIdentity } from './access'
import { workspaceConfiguration } from './configuration'

export async function approveHoldingStaff(user: User, sessionId: string) {
  const config = workspaceConfiguration()
  const identity = linkedGoogleIdentity(user)
  if (!config || !identity) return null

  const [{ getPayload }, { default: payloadConfig }, { approvedStaff }] = await Promise.all([
    import('payload'),
    import('@payload-config'),
    import('./approvals'),
  ])
  const payload = await getPayload({ config: payloadConfig })
  const workspace = await approvedStaff(payload, { subject: user.id, sessionId, identity, config })
  if (!workspace) return null
  const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
  const staff = await findUserBySupabaseId(payload, {
    userType: 'platform',
    supabaseUserId: user.id,
    userEmail: identity.email,
    workspace,
  })
  return staff ? workspace : null
}
