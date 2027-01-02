import type { User } from '@supabase/supabase-js'
import { resolveWorkspaceApproval } from './access'

async function loadPayload() {
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
  return getPayload({ config })
}

export async function approveHoldingStaff(user: User, sessionId: string, headers?: Headers) {
  const approval = await resolveWorkspaceApproval(user, sessionId, loadPayload, headers)
  if (!approval) return null
  const { payload, identity, workspace } = approval
  const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
  const staff = await findUserBySupabaseId(payload, {
    userType: 'platform',
    supabaseUserId: user.id,
    userEmail: identity.email,
    workspace,
  })
  return staff ? workspace : null
}
