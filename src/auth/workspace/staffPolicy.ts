import type { Payload } from 'payload'
import { isDeepStrictEqual } from 'node:util'
import { matchesRelease, type StaffTrial } from './staffRelease'
import { workspaceConfiguration, workspaceRuntime, type WorkspaceConfiguration } from './configuration'

function nonProductionPasswords(headers?: Headers) {
  if (/^findmydoc\.eu\.?(?::\d+)?$/i.test(headers?.get('host') ?? '')) return false
  const { DEPLOYMENT_ENVIRONMENT, VERCEL_ENV, NEXT_PUBLIC_SERVER_URL } = process.env
  const targets = [
    VERCEL_ENV,
    DEPLOYMENT_ENVIRONMENT,
    process.env.VERCEL_TARGET_ENV,
    process.env.NEXT_PUBLIC_DEPLOYMENT_ENV,
    process.env.NEXT_PUBLIC_VERCEL_ENV,
  ]
  if (process.env.RELEASE_VERSION !== undefined || NEXT_PUBLIC_SERVER_URL === 'https://findmydoc.eu') return false
  if (process.env.VERCEL === '1' || process.env.VERCEL_DEPLOYMENT_ID) {
    return (
      process.env.VERCEL === '1' &&
      Boolean(process.env.VERCEL_DEPLOYMENT_ID) &&
      VERCEL_ENV === 'preview' &&
      DEPLOYMENT_ENVIRONMENT === 'preview' &&
      targets.every((value) => value === undefined || value === 'preview') &&
      (NEXT_PUBLIC_SERVER_URL === 'https://preview.findmydoc.eu' ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(NEXT_PUBLIC_SERVER_URL ?? ''))
    )
  }
  if (targets.some((value) => value && value !== 'test' && value !== 'development')) return false
  if (process.env.NODE_ENV === 'test') return true
  return (
    (DEPLOYMENT_ENVIRONMENT === 'development' || DEPLOYMENT_ENVIRONMENT === 'test') &&
    /^http:\/\/localhost:\d+$/.test(NEXT_PUBLIC_SERVER_URL ?? '')
  )
}

async function loadPayload() {
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
  return getPayload({ config })
}

async function productionPolicy(payload?: Payload, headers?: Headers) {
  if (workspaceRuntime()?.environment !== 'production' || (headers && headers.get('host') !== 'findmydoc.eu'))
    return null
  try {
    const { readStaffRelease } = await import('@/auth/actions/protocol/storage')
    const current = await readStaffRelease(payload ?? (await loadPayload()))
    if (
      !current ||
      !matchesRelease(current.decision.release) ||
      current.decision.release.deployment !== process.env.VERCEL_DEPLOYMENT_ID
    )
      return null
    return current.decision
  } catch {
    return null
  }
}

export async function staffPasswordAllowed(payload?: Payload, headers?: Headers) {
  if (nonProductionPasswords(headers)) return true
  const decision = await productionPolicy(payload, headers)
  return decision?.phase === 'password' || decision?.phase === 'continuity'
}

type Methods = { password: boolean; google: WorkspaceConfiguration | null; trial?: StaffTrial }

export async function staffLoginMethods(payload: Payload, headers: Headers): Promise<Methods> {
  const google = workspaceConfiguration(headers)
  if (nonProductionPasswords(headers)) return { password: true, google }
  const decision = await productionPolicy(payload, headers)
  if (!decision) return { password: false, google: null }
  if (decision.phase === 'password' || (decision.phase === 'continuity' && decision.expiresAt <= Date.now()))
    return { password: true, google: null }
  const trial = decision.phase === 'continuity' ? { ...decision.admin, expiresAt: decision.expiresAt } : undefined
  const expected = { ...decision.workspace, origin: decision.release.origin, environment: 'production' }
  return { password: Boolean(trial), google: isDeepStrictEqual(google, expected) ? google : null, trial }
}

export async function emailAccountAllowed(userType: unknown, headers: Headers) {
  return userType === 'patient' || userType === 'clinic' || staffPasswordAllowed(undefined, headers)
}
