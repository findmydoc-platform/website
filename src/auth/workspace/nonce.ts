import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { workspaceRuntime } from './configuration'
import { challengeLifetimeMs } from './timing'

export const challengeCookie = 'staff-google-challenge'

function signature(secret: string, clientId: string, value: string) {
  const runtime = workspaceRuntime()
  if (!runtime) throw new Error('Workspace sign-in is unavailable')
  return createHmac('sha256', secret)
    .update(JSON.stringify(['staff-google:v3', runtime.origin, clientId, value]))
    .digest('base64url')
}

function googleNonce(raw: string) {
  return createHash('sha256').update(raw).digest('hex')
}

function signedCookie(secret: string, clientId: string, raw: string, issuedAt: number, retainUntil: number) {
  const value = [raw, issuedAt, retainUntil].join('.')
  return value + '.' + signature(secret, clientId, value)
}

export function createChallenge(secret: string, clientId: string) {
  const raw = randomBytes(32).toString('base64url')
  const issuedAt = Date.now()
  const cookie = signedCookie(secret, clientId, raw, issuedAt, issuedAt + 11 * challengeLifetimeMs)
  return { nonce: googleNonce(raw), cookie }
}

export function readChallenge(cookie: string | undefined, secret: string, clientId: string) {
  if (!cookie || !/^[-_A-Za-z0-9]{43}\.\d{13}\.\d{13}\.[-_A-Za-z0-9]{43}$/.test(cookie)) return null
  const [raw, issuedAt, retention, proof] = cookie.split('.') as [string, string, string, string]
  const age = Date.now() - Number(issuedAt)
  if (age < 0 || age >= challengeLifetimeMs) return null
  const expected = signature(secret, clientId, cookie.slice(0, cookie.lastIndexOf('.')))
  if (!timingSafeEqual(Buffer.from(proof), Buffer.from(expected))) return null
  return {
    raw,
    nonce: googleNonce(raw),
    expiresAt: Number(issuedAt) + challengeLifetimeMs,
    retainUntil: Number(retention),
  }
}

export function extendChallenge(cookie: string | undefined, secret: string, clientId: string, nonce: string) {
  const previous = readChallenge(cookie, secret, clientId)
  const now = Date.now()
  if (!previous || previous.nonce !== nonce || now + challengeLifetimeMs > previous.retainUntil) return null
  return {
    cookie: signedCookie(secret, clientId, previous.raw, now, previous.retainUntil),
    canExtend: now + 2 * challengeLifetimeMs <= previous.retainUntil,
  }
}
