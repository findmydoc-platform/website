import { randomUUID } from 'node:crypto'
import type { Payload, PayloadRequest } from 'payload'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bindProtocolStorage, publishStaffRelease, readStaffRelease } from '@/auth/actions/protocol/storage'
import { staffLoginMethods, staffPasswordAllowed } from '@/auth/workspace/staffPolicy'
import { productionRelease, productionWorkspace, workspaceProvider } from '../../fixtures/workspaceSignIn'
import { workspaceGrantStore } from '../helpers/workspaceGrantStore'
import { POST } from '@/app/api/auth/workspace/route'
import { workspaceApproval } from '@/auth/workspace/access'

const { records, payload, staffById, staffLookup } = workspaceGrantStore(72)
const cookie = vi.hoisted(() => vi.fn())
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next/headers.js', () => ({ cookies: async () => ({ getAll: () => [], set: cookie }) }))
const snapshots = new WeakMap<PayloadRequest, typeof records>()
vi.mock('payload', () => ({
  getPayload: async () => payload,
  createLocalReq: async ({ req }: { req?: PayloadRequest }, payload: Payload) => ({ ...req, payload }),
  initTransaction: async (req: PayloadRequest) => {
    req.transactionID = randomUUID()
    snapshots.set(req, new Map(records))
    return true
  },
  commitTransaction: vi.fn(),
  killTransaction: (req: PayloadRequest) => {
    records.clear()
    for (const [key, record] of snapshots.get(req)!) records.set(key, record)
  },
}))
const headers = new Headers({ host: 'findmydoc.eu' })
const baseline = { phase: 'password', release: productionRelease } as const
const cutover = { phase: 'google-only', release: productionRelease, workspace: productionWorkspace } as const
let production: Awaited<ReturnType<typeof workspaceProvider>>

beforeEach(async () => {
  records.clear()
  staffById.mockReset()
  cookie.mockReset()
  production = await workspaceProvider(randomUUID(), 'staff@findmydoc.eu', 'production')
  production.install()
  staffById.mockResolvedValue({ id: 72, role: 'admin', supabaseUserId: production.auth.user.id })
  staffLookup
    .mockReset()
    .mockResolvedValue({
      id: 72,
      role: 'admin',
      supabaseUserId: production.auth.user.id,
      email: production.auth.user.email,
    })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function publish(expected: number | null, change: Parameters<typeof publishStaffRelease>[2]) {
  vi.stubEnv('VERCEL', undefined)
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', undefined)
  try {
    return await publishStaffRelease(payload, expected, change)
  } finally {
    production.install()
  }
}

it('allows passwords only for the production deployment with an explicit initial decision', async () => {
  expect(await staffPasswordAllowed(payload, headers)).toBe(false)
  await publish(null, baseline)
  expect(await staffPasswordAllowed(payload, headers)).toBe(true)
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_obsolete')
  expect(await staffPasswordAllowed(payload, headers)).toBe(false)
})

function continuity() {
  return {
    phase: 'continuity',
    release: productionRelease,
    workspace: productionWorkspace,
    admin: { id: 72, subject: production.auth.user.id },
    expiresAt: Date.now() + 600000,
  } as const
}

it('expires only the Google trial and preserves approved passwords while the administrator check is outstanding', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const initial = await publish(null, baseline)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: true, google: null })
  const trial = continuity()
  await publish(initial, trial)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({
    password: true,
    google: { ...productionWorkspace, environment: 'production' },
    trial: { ...trial.admin, expiresAt: trial.expiresAt },
  })
  vi.setSystemTime(trial.expiresAt)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: true, google: null })
  expect(await staffPasswordAllowed(payload)).toBe(true)
})

async function switchToGoogle() {
  const initial = await publish(null, baseline)
  const trial = await publish(initial, continuity())
  return publish(trial, cutover)
}

it('enforces a separate cutover decision and never restores staff passwords on rollback or configuration loss', async () => {
  const initial = await publish(null, baseline)
  await expect(publish(initial, cutover)).rejects.toThrow()
  const trial = await publish(initial, continuity())
  await expect(publish(initial, cutover)).rejects.toThrow()
  const revision = await publish(trial, cutover)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: false, google: productionWorkspace })
  expect(await staffPasswordAllowed(payload)).toBe(false)
  await expect(publish(revision, baseline)).rejects.toThrow()
  await expect(publish(revision, continuity())).rejects.toThrow()
  vi.stubEnv('GOOGLE_WORKSPACE_CLIENT_ID', undefined)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: false, google: null })
  expect(await readStaffRelease(payload)).toEqual({ revision, decision: cutover })
})

it('rejects generic policy writes and inconsistent or missing state after cutover', async () => {
  const revision = await switchToGoogle()
  const generic = bindProtocolStorage({ payload } as PayloadRequest, 'auth-workspace:')
  const stored = [...records.values()].find((record) => record.id === revision)!
  await expect(generic.remove(revision)).rejects.toThrow()
  await expect(generic.append(stored.key, baseline)).rejects.toThrow()
  stored.data = baseline
  expect(await staffPasswordAllowed(payload)).toBe(false)
  records.delete(stored.key)
  expect(await staffPasswordAllowed(payload)).toBe(false)
  await expect(publish(null, baseline)).rejects.toThrow()
})

it('rejects direct publication in a running application and does not let a stale worker change the release', async () => {
  await expect(publishStaffRelease(payload, null, baseline)).rejects.toThrow()
  const revision = await publish(null, baseline)
  await expect(publish(null, baseline)).rejects.toThrow()
  expect(await readStaffRelease(payload)).toEqual({ revision, decision: baseline })
})

it('rejects an unverified, extended or stale trial and a change of identity at cutover', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const now = Date.now()
  await expect(publish(null, continuity())).rejects.toThrow()
  const initial = await publish(null, baseline)
  await expect(publish(initial, { ...continuity(), expiresAt: now })).rejects.toThrow()
  await expect(publish(initial, { ...continuity(), expiresAt: now + 1800001 })).rejects.toThrow()
  await expect(
    publish(initial, { ...continuity(), release: { ...productionRelease, deployment: 'dpl_other' } }),
  ).rejects.toThrow()
  await expect(
    publish(initial, {
      ...continuity(),
      workspace: { ...productionWorkspace, authOrigin: 'https://other.supabase.co' },
    }),
  ).rejects.toThrow()
  staffById.mockResolvedValueOnce({ role: 'support', supabaseUserId: production.auth.user.id })
  await expect(publish(initial, continuity())).rejects.toThrow()
  const trial = await publish(initial, { ...continuity(), expiresAt: now + 1800000 })
  staffById.mockResolvedValueOnce({ role: 'admin', supabaseUserId: randomUUID() })
  await expect(publish(trial, cutover)).rejects.toThrow()
  await expect(
    publish(trial, {
      ...cutover,
      workspace: { ...productionWorkspace, serviceAccount: 'other@offline-project.iam.gserviceaccount.com' },
    }),
  ).rejects.toThrow()
  vi.setSystemTime(now + 1800000)
  await expect(publish(trial, cutover)).rejects.toThrow()
  expect(await staffPasswordAllowed(payload)).toBe(true)
})

it('rebinds a later release to Google only and removes access for the retired deployment', async () => {
  const revision = await switchToGoogle()
  const next = { ...productionRelease, deployment: 'dpl_next' }
  const rebound = await publish(revision, { ...cutover, release: next })
  expect(await staffLoginMethods(payload, headers)).toEqual({ password: false, google: null })
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', next.deployment)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: false, google: productionWorkspace })
  await expect(publish(rebound, baseline)).rejects.toThrow()
})

it.each([
  ['RELEASE_VERSION', 'v0.9.9'],
  ['DEPLOYMENT_COMMIT_SHA', 'b'.repeat(40)],
  ['NEXT_PUBLIC_SUPABASE_URL', 'https://other.supabase.co'],
  ['NEXT_PUBLIC_SERVER_URL', 'https://preview.findmydoc.eu'],
  ['VERCEL_ENV', 'preview'],
  ['DEPLOYMENT_ENVIRONMENT', undefined],
  ['VERCEL', '0'],
  ['VERCEL_DEPLOYMENT_ID', undefined],
  ['VERCEL_TARGET_ENV', 'development'],
  ['NEXT_PUBLIC_VERCEL_ENV', 'development'],
  ['NEXT_PUBLIC_DEPLOYMENT_ENV', 'development'],
] as const)('rejects production password use after drift in %s', async (key, value) => {
  await publish(null, baseline)
  vi.stubEnv(key, value)
  expect(await staffPasswordAllowed(payload, headers)).toBe(false)
  expect(await staffLoginMethods(payload, headers)).toEqual({ password: false, google: null })
})

it('refuses a forwarded production alias or an unreadable decision', async () => {
  await publish(null, baseline)
  const alias = new Headers({ host: 'branch.vercel.app', 'x-forwarded-host': 'findmydoc.eu' })
  expect(await staffPasswordAllowed(payload, alias)).toBe(false)
  const failure = vi.spyOn(payload, 'find').mockRejectedValueOnce(new Error('offline'))
  expect(await staffPasswordAllowed(payload, headers)).toBe(false)
  failure.mockRestore()
})

function workspaceRequest(body: object, challenge?: string) {
  const requestHeaders = new Headers(headers)
  requestHeaders.set('origin', production.origin)
  requestHeaders.set('content-type', 'application/json')
  requestHeaders.set('x-vercel-oidc-token', production.oidc)
  if (challenge) requestHeaders.set('cookie', challenge)
  return POST(
    new NextRequest(production.origin + '/api/auth/workspace', {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  )
}

async function signIn() {
  const response = await workspaceRequest({ action: 'start' })
  expect(response.status).toBe(200)
  const challenge = response.headers.get('set-cookie')!
  expect(challenge).toMatch(/; Secure(?:;|$)/i)
  const credential = await production.google((await response.json()).nonce)
  production.auth.idToken = credential
  return workspaceRequest({ action: 'complete', credential }, challenge.split(';')[0])
}

it('restricts the production Google trial to the existing administrator and rechecks policy on every request', async () => {
  const initial = await publish(null, baseline)
  expect((await workspaceRequest({ action: 'start' })).status).toBe(404)
  const trial = await publish(initial, continuity())
  staffLookup.mockResolvedValueOnce(null)
  expect((await signIn()).status).toBe(403)
  expect(production.calls.updates).toBe(0)
  expect(cookie).not.toHaveBeenCalled()
  expect((await signIn()).status).toBe(200)
  const user = { ...production.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
  const check = () => workspaceApproval(payload, headers)!(user, production.sessionId)
  expect(await check()).toMatchObject({ staffId: 72, role: 'admin' })
  await publish(trial, baseline)
  expect(await check()).toBeNull()
})
