import type { SupabaseClient, User } from '@supabase/supabase-js'
import { z } from 'zod'

import { isTemporarySupabaseAuthError, type SupabaseAuthErrorLike } from './supabaseAuthPolicy'

type SessionAuth = Pick<SupabaseClient['auth'], 'getClaims' | 'getSession' | 'getUser'>
type SessionUser = { user: User | null; error: SupabaseAuthErrorLike | null; sessionId?: string }
type SessionProof = { status: 'verified'; subject: string; sessionId: string } | { status: 'invalid' | 'unavailable' }

export const callbackErrorKeys = ['error', 'error_code', 'error_description'] as const

const emailFactors = new Set(['password', 'otp', 'magiclink', 'invite', 'recovery', 'email/signup'])
const additionalFactors = new Set(['token_refresh', 'totp', 'mfa/totp', 'mfa/phone'])
const sessionClaims = z.object({
  sub: z.string().min(1),
  session_id: z.uuid(),
  role: z.literal('authenticated'),
  aud: z.literal('authenticated'),
  amr: z.array(z.object({ method: z.string(), timestamp: z.number().int().positive() })).min(1),
})

export function classifyEmailClaims(claims: unknown, subject?: string): SessionProof {
  const parsed = sessionClaims.safeParse(claims)
  if (!parsed.success || (subject !== undefined && parsed.data.sub !== subject)) return { status: 'invalid' }
  const methods = parsed.data.amr.map((factor) => factor.method)
  if (!methods.some((method) => emailFactors.has(method))) return { status: 'invalid' }
  if (methods.some((method) => !emailFactors.has(method) && !additionalFactors.has(method)))
    return { status: 'invalid' }
  return { status: 'verified', subject: parsed.data.sub, sessionId: parsed.data.session_id }
}

export async function verifyEmailSession(
  auth: Pick<SessionAuth, 'getClaims'>,
  token: string,
  subject?: string,
): Promise<SessionProof> {
  if (!token) return { status: 'invalid' }
  try {
    const { data, error } = await auth.getClaims(token)
    if (error) return { status: isTemporarySupabaseAuthError(error) ? 'unavailable' : 'invalid' }
    return classifyEmailClaims(data?.claims, subject)
  } catch {
    return { status: 'unavailable' }
  }
}

export async function readSupabaseSessionUser(auth: SessionAuth, bearer?: string): Promise<SessionUser> {
  let token = bearer
  if (token === undefined) {
    const { data, error } = await auth.getSession()
    if (error || !data.session) return { user: null, error }
    token = data.session.access_token
  }
  if (!token) return { user: null, error: null }
  const { data, error } = await auth.getUser(token)
  if (error || !data.user?.id) return { user: null, error }
  const verification = await verifyEmailSession(auth, token, data.user.id)
  if (verification.status === 'unavailable') return { user: null, error: { status: 503 } }
  if (verification.status !== 'verified') return { user: null, error: null }
  return { user: data.user, error: null, sessionId: verification.sessionId }
}
