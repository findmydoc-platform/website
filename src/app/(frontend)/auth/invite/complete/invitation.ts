'use server'

import { headers } from 'next/headers'
import { z } from 'zod'
import { invitationBinding, isInvitationBinding } from '@/auth/utilities/invitationSession'
import { verifyEmailSession } from '@/auth/utilities/sessionAuthentication'
import { createVerificationClient } from '@/auth/utilities/supaBaseServer'
import { isSupabasePasswordRejection, isTemporarySupabaseAuthError } from '@/auth/utilities/supabaseAuthPolicy'
import { updateSupabasePassword } from '@/auth/utilities/supabasePassword'
import { emailAccountAllowed } from '@/auth/workspace/staffPolicy'

const request = z.strictObject({
  token: z.string().min(1).max(8192),
  binding: z.string().refine(isInvitationBinding),
  password: z.string().min(8).optional(),
})

type Outcome = 'invalid' | 'unavailable' | 'verified' | 'saved' | 'weak_password' | 'same_password'

export async function verifyInvitation(input: z.infer<typeof request>): Promise<Outcome> {
  const parsed = request.safeParse(input)
  if (!parsed.success) return 'invalid'
  const { token, binding, password } = parsed.data
  try {
    const { auth } = createVerificationClient(AbortSignal.timeout(10000))
    const { data, error } = await auth.getUser(token)
    if (error || !data.user?.id) return isTemporarySupabaseAuthError(error) ? 'unavailable' : 'invalid'
    const proof = await verifyEmailSession(auth, token, data.user.id)
    if (proof.status !== 'verified') return proof.status
    if ((await invitationBinding(proof)) !== binding) return 'invalid'
    if (!(await emailAccountAllowed(data.user.app_metadata?.user_type, await headers()))) return 'invalid'
    if (password === undefined) return 'verified'
    const result = await updateSupabasePassword(token, password)
    if (isSupabasePasswordRejection(result.error)) return result.error.code
    return result.data.user?.id === proof.subject ? 'saved' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}
