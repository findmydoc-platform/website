import type { SupabaseClient, User } from '@supabase/supabase-js'
import { z } from 'zod'

import type { WorkspaceGrant } from '@/auth/workspace/approvals'
import { isPlatformUser, isTemporarySupabaseAuthError, type SupabaseAuthErrorLike } from './supabaseAuthPolicy'

type SessionAuth = Pick<SupabaseClient['auth'], 'getClaims' | 'getSession' | 'getUser'>
type SessionUser = {
  user: User | null
  error: SupabaseAuthErrorLike | null
  sessionId?: string
  workspace?: WorkspaceGrant
}
type SessionProof =
  { status: 'verified'; subject: string; sessionId: string; oauth?: true } | { status: 'invalid' | 'unavailable' }
type ApproveOAuth = (user: User, sessionId: string) => Promise<WorkspaceGrant | null>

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

function classifyClaims(claims: unknown, subject?: string): SessionProof {
  const parsed = sessionClaims.safeParse(claims)
  if (!parsed.success || (subject !== undefined && parsed.data.sub !== subject)) return { status: 'invalid' }
  const methods = parsed.data.amr.map((factor) => factor.method)
  if (methods.includes('oauth') && methods.every((method) => method === 'oauth' || additionalFactors.has(method))) {
    return { status: 'verified', subject: parsed.data.sub, sessionId: parsed.data.session_id, oauth: true }
  }
  if (!methods.some((method) => emailFactors.has(method))) return { status: 'invalid' }
  if (methods.some((method) => !emailFactors.has(method) && !additionalFactors.has(method)))
    return { status: 'invalid' }
  return { status: 'verified', subject: parsed.data.sub, sessionId: parsed.data.session_id }
}

function emailOnly(proof: SessionProof): SessionProof {
  return 'oauth' in proof ? { status: 'invalid' } : proof
}

export function classifyEmailClaims(claims: unknown, subject?: string): SessionProof {
  return emailOnly(classifyClaims(claims, subject))
}

export async function verifySession(
  auth: Pick<SessionAuth, 'getClaims'>,
  token: string,
  subject?: string,
): Promise<SessionProof> {
  if (!token) return { status: 'invalid' }
  try {
    const { data, error } = await auth.getClaims(token)
    if (error) return { status: isTemporarySupabaseAuthError(error) ? 'unavailable' : 'invalid' }
    return classifyClaims(data?.claims, subject)
  } catch {
    return { status: 'unavailable' }
  }
}

export async function verifyEmailSession(
  auth: Pick<SessionAuth, 'getClaims'>,
  token: string,
  subject?: string,
): Promise<SessionProof> {
  return emailOnly(await verifySession(auth, token, subject))
}

export async function prepareSupabaseSessionUser(
  auth: SessionAuth,
  bearer?: string,
  approveOAuth?: ApproveOAuth,
  allowStaffEmail?: () => Promise<boolean>,
): Promise<SessionUser & { confirmWorkspace?: () => Promise<SessionUser> }> {
  let token = bearer
  if (token === undefined) {
    const { data, error } = await auth.getSession()
    if (error || !data.session) return { user: null, error }
    token = data.session.access_token
  }
  if (!token) return { user: null, error: null }
  const { data, error } = await auth.getUser(token)
  if (error || !data.user?.id) return { user: null, error }
  const verification = await verifySession(auth, token, data.user.id)
  if (verification.status === 'unavailable') return { user: null, error: { status: 503 } }
  if (verification.status !== 'verified') return { user: null, error: null }
  if (verification.oauth) {
    const user = data.user
    return {
      user: null,
      error: null,
      async confirmWorkspace() {
        const workspace = await approveOAuth?.(user, verification.sessionId)
        if (!workspace) return { user: null, error: null }
        return { user, error: null, sessionId: verification.sessionId, workspace }
      },
    }
  }
  if (isPlatformUser(data.user) && !(await allowStaffEmail?.())) return { user: null, error: null }
  return { user: data.user, error: null, sessionId: verification.sessionId }
}

export async function readSupabaseSessionUser(
  auth: SessionAuth,
  bearer?: string,
  approveOAuth?: ApproveOAuth,
  allowStaffEmail?: () => Promise<boolean>,
): Promise<SessionUser> {
  const session = await prepareSupabaseSessionUser(auth, bearer, approveOAuth, allowStaffEmail)
  return session.confirmWorkspace ? session.confirmWorkspace() : session
}
