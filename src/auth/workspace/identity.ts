import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'

import { normalizeEmail } from '@/auth/utilities/emailNormalization'

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 4000 })
const identity = z.object({
  sub: z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/),
  hd: z.literal('findmydoc.eu'),
  email: z.email().transform(normalizeEmail).pipe(z.string().endsWith('@findmydoc.eu')),
  email_verified: z.literal(true),
  nonce: z.string(),
  aud: z.string(),
  azp: z.string().optional(),
})

export type GoogleIdentity = { id: string; email: string }

export async function googleIdentity(token: string, clientId: string, nonce: string): Promise<GoogleIdentity | null> {
  try {
    const { payload } = await jwtVerify(token, googleKeys, {
      algorithms: ['RS256'],
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: clientId,
      requiredClaims: ['exp', 'iat', 'sub'],
      maxTokenAge: 300,
    })
    const claims = identity.safeParse(payload)
    if (
      !claims.success ||
      claims.data.nonce !== nonce ||
      (claims.data.azp !== undefined && claims.data.azp !== clientId)
    )
      return null
    return { id: claims.data.sub, email: claims.data.email }
  } catch {
    return null
  }
}
