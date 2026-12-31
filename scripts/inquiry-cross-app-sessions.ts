import { randomUUID } from 'node:crypto'
import { SignJWT } from 'jose'
import { syntheticSessionClaims } from '../tests/fixtures/supabaseSession'

export const subjects = {
  clinic: '00000000-0000-4000-8000-000000000001',
  secondClinic: '00000000-0000-4000-8000-000000000004',
  foreignClinic: '00000000-0000-4000-8000-000000000002',
  patient: '00000000-0000-4000-8000-000000000003',
} as const

export async function createCrossAppTokens(authOrigin: string, signingKey: Uint8Array) {
  function syntheticJwt(subject: string) {
    const { data } = syntheticSessionClaims(subject, 'password', randomUUID())
    if (!data) throw new Error('Cross-app sessions require a subject')
    return new SignJWT(data.claims)
      .setIssuer(authOrigin + '/auth/v1')
      .setIssuedAt()
      .setExpirationTime(4_102_444_800)
      .setProtectedHeader({ alg: 'HS256' })
      .sign(signingKey)
  }

  return {
    clinic: await syntheticJwt(subjects.clinic),
    secondClinic: await syntheticJwt(subjects.secondClinic),
    foreignClinic: await syntheticJwt(subjects.foreignClinic),
    patient: await syntheticJwt(subjects.patient),
  } as const
}
