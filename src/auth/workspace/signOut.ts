import type { Payload } from 'payload'
import { verifySession } from '@/auth/utilities/sessionAuthentication'
import { clearLocalAuthSession, createClient } from '@/auth/utilities/supaBaseServer'
import { revokeSession } from './approvals'

export async function logoutWorkspace(loadPayload: () => Promise<Payload>) {
  const { auth } = await createClient(AbortSignal.timeout(6000))
  const { data, error } = await auth.getSession()
  if (error) throw new Error('Unable to verify current session')
  if (!data.session) return false
  const verified = await verifySession(auth, data.session.access_token)
  if (verified.status !== 'verified') throw new Error('Unable to verify current session')
  if (!verified.oauth) return false
  await revokeSession(await loadPayload(), verified)
  try {
    const result = await auth.signOut({ scope: 'local' })
    if (result.error) throw new Error('Unable to confirm sign-out')
  } finally {
    await clearLocalAuthSession()
  }
  return true
}
