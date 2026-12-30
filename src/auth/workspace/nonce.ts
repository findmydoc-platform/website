import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const challengeLifetime = 300
export const challengeCookie = 'staff-google-challenge'

function signature(secret: string, clientId: string, raw: string, issuedAt: string) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['staff-google:v1', clientId, raw, issuedAt]))
    .digest('base64url')
}

function googleNonce(raw: string) {
  return createHash('sha256').update(raw).digest('hex')
}

export function createChallenge(secret: string, clientId: string) {
  const raw = randomBytes(32).toString('base64url')
  const issuedAt = String(Date.now())
  const cookie = [raw, issuedAt, signature(secret, clientId, raw, issuedAt)].join('.')
  return { nonce: googleNonce(raw), cookie }
}

export function readChallenge(cookie: string | undefined, secret: string, clientId: string) {
  if (!cookie || !/^[-_A-Za-z0-9]{43}\.\d{13}\.[-_A-Za-z0-9]{43}$/.test(cookie)) return null
  const raw = cookie.slice(0, 43)
  const issuedAt = cookie.slice(44, 57)
  const proof = cookie.slice(58)
  const age = Date.now() - Number(issuedAt)
  if (age < 0 || age >= challengeLifetime * 1000) return null
  const expected = signature(secret, clientId, raw, issuedAt)
  if (!timingSafeEqual(Buffer.from(proof), Buffer.from(expected))) return null
  return { raw, nonce: googleNonce(raw), expiresAt: Number(issuedAt) + challengeLifetime * 1000 }
}
