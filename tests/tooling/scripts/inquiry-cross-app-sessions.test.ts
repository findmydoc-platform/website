import { jwtVerify } from 'jose'
import { expect, it } from 'vitest'

import { createCrossAppTokens, subjects } from '../../../scripts/inquiry-cross-app-sessions'

it('passes distinct signed password sessions through the Clinic Dashboard acceptance environment', async () => {
  const origin = 'https://auth.example.invalid'
  const signingKey = crypto.getRandomValues(new Uint8Array(32))
  const tokens = await createCrossAppTokens(origin, signingKey)
  const sessions = new Set<string>()

  for (const actor of ['clinic', 'secondClinic', 'foreignClinic', 'patient'] as const) {
    const { payload } = await jwtVerify(tokens[actor], signingKey, {
      algorithms: ['HS256'],
      audience: 'authenticated',
      issuer: origin + '/auth/v1',
      subject: subjects[actor],
      requiredClaims: ['iat', 'exp'],
    })
    expect(payload).toMatchObject({
      role: 'authenticated',
      amr: [{ method: 'password', timestamp: expect.any(Number) }],
      session_id: expect.any(String),
    })
    sessions.add(String(payload.session_id))
  }

  expect(sessions.size).toBe(4)
  for (const token of [tokens.clinic, tokens.secondClinic, tokens.foreignClinic]) {
    expect(token.length).toBeLessThanOrEqual(500)
  }
})
