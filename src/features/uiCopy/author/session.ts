import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'
import { createClient } from '@/auth/utilities/supaBaseServer'

export type CopyAuthor = { subject: string; session: string }
const sessionClaims = z.object({ sub: z.string(), session_id: z.uuid(), role: z.literal('authenticated') })

// Keep the preview bound across token rotations from the same verified Supabase session.
export async function currentCopyAuthor(req: PayloadRequest): Promise<CopyAuthor | 401 | 403> {
  if (!req.user) return 401
  if (req.user.collection !== 'platformStaff' || !req.user.supabaseUserId) return 403
  await requireCurrentPlatformStaff(req, { allowedRoles: ['admin', 'content-manager'] })
  const supabase = await createClient(AbortSignal.timeout(6000))
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession()
  if (error || !session) return 401
  const result = await supabase.auth.getClaims(session.access_token)
  const claims = sessionClaims.safeParse(result.data?.claims)
  if (result.error || !claims.success || claims.data.sub !== req.user.supabaseUserId) return 401
  return { subject: claims.data.sub, session: claims.data.session_id }
}
