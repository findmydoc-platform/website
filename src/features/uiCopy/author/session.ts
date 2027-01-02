import type { PayloadRequest } from 'payload'

import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'
import { createClient } from '@/auth/utilities/supaBaseServer'
import { verifySession } from '@/auth/utilities/sessionAuthentication'
import { matchesPrincipalSession } from '@/auth/workspace/access'
import { readBearerCredential } from '@/auth/utilities/supabaseAuthPolicy'

export type CopyAuthor = { subject: string; session: string }

export async function currentCopyAuthor(req: PayloadRequest): Promise<CopyAuthor | 401 | 403> {
  if (!req.user) return 401
  if (req.user.collection !== 'platformStaff' || !req.user.supabaseUserId) return 403
  await requireCurrentPlatformStaff(req, { allowedRoles: ['admin', 'content-manager'] })
  const credential = readBearerCredential(req.headers)
  if (credential.status === 'invalid') return 401
  const { auth } = await createClient(AbortSignal.timeout(6000))
  let token = credential.token
  if (credential.status === 'absent') {
    const { data, error } = await auth.getSession()
    if (error || !data.session) return 401
    token = data.session.access_token
  }
  if (!token) return 401
  const proof = await verifySession(auth, token, req.user.supabaseUserId)
  if (proof.status !== 'verified' || !matchesPrincipalSession(req.user, proof.sessionId, !!proof.oauth)) return 401
  return { subject: proof.subject, session: proof.sessionId }
}
