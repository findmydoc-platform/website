import 'server-only'
import { decodeJwt, decodeProtectedHeader } from 'jose'
import { z } from 'zod'
import { createVerificationClient, revokePendingSession } from './supaBaseServer'
import { classifyEmailClaims } from './sessionAuthentication'

const signingAlgorithms = z.enum(['ES256', 'RS256', 'HS256'])
const unsupported = { error: { status: 400 } } as const

export async function verifyServerEmailOtp(
  tokenHash: string,
  type: 'invite' | 'recovery' | 'magiclink',
  signal?: AbortSignal,
) {
  const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
  if (project.protocol !== 'https:' || project.href !== project.origin + '/') throw new Error('Invalid Auth provider')
  const client = createVerificationClient(signal)
  const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type })
  if (error) return { error }
  const { user, session } = data
  if (!user?.id || session?.user?.id !== user.id) return unsupported
  try {
    const token = session.access_token
    if (!token.split('.')[2]) return unsupported
    const header = decodeProtectedHeader(token)
    if (!signingAlgorithms.safeParse(header.alg).success) return unsupported
    const claims = decodeJwt(token)
    if (claims.iss !== project.origin + '/auth/v1' || typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now())
      return unsupported
    const proof = classifyEmailClaims(claims, user.id)
    if (proof.status !== 'verified') return unsupported
    return {
      error: null,
      user,
      proof,
      commitSession: client.commitSession,
      discardSession: () => revokePendingSession(token),
    }
  } catch {
    return unsupported
  }
}
