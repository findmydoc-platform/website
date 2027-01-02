import { randomUUID } from 'node:crypto'
import type { Payload, PayloadRequest } from 'payload'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bindProtocolStorage, publishStaffRelease, readStaffRelease } from '@/auth/actions/protocol/storage'
import { staffLoginMethods, staffPasswordAllowed } from '@/auth/workspace/staffPolicy'
import { productionRelease, productionWorkspace, workspaceProvider } from '../../fixtures/workspaceSignIn'
import { workspaceGrantStore } from '../helpers/workspaceGrantStore'
import { POST } from '@/app/api/auth/workspace/route'
import { POST as passwordLogin } from '@/app/api/auth/login/route'
import { workspaceApproval } from '@/auth/workspace/access'

const { records, payload, beforeCreate, staffById, staffLookup } = workspaceGrantStore(72)
const cookie = vi.hoisted(() => vi.fn())
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/auth/utilities/supabaseLogger', () => ({
  getSupabaseLogger: async () => ({ error: vi.fn(), warn: vi.fn() }),
}))
vi.mock('next/headers.js', () => ({ cookies: async () => ({ getAll: () => [], set: cookie }) }))
const snapshots = new WeakMap<PayloadRequest, typeof records>()
vi.mock('payload', async (load) => ({
  ...(await load<typeof import('payload')>()),
  getPayload: async () => payload,
  createLocalReq: async ({ req }: { req?: PayloadRequest }, payload: Payload) => ({ ...req, payload }),
  initTransaction: async (req: PayloadRequest) => {
    req.transactionID = randomUUID()
    snapshots.set(req, new Map(records))
    return true
  },
  commitTransaction: (req: PayloadRequest) => {
    snapshots.delete(req)
  },
  killTransaction: (req: PayloadRequest) => {
    const snapshot = snapshots.get(req)
    if (!snapshot) return
    snapshots.delete(req)
    records.clear()
    for (const [key, record] of snapshot) records.set(key, record)
  },
}))
const headers = new Headers({ host: 'findmydoc.eu' })
const baseline = { phase: 'password', release: productionRelease } as const
const cutover = { phase: 'google-only', release: productionRelease, workspace: productionWorkspace } as const
let production: Awaited<ReturnType<typeof workspaceProvider>>

beforeEach(async () => {
  records.clear()
  beforeCreate.mockReset()
  staffById.mockReset()
  cookie.mockReset()
  production = await workspaceProvider(randomUUID(), 'staff@findmydoc.eu', 'production')
  production.install()
  staffById.mockResolvedValue({ id: 72, role: 'admin', supabaseUserId: production.auth.user.id })
  staffLookup.mockReset().mockResolvedValue({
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

it('denies a different Google reader even with complete production configuration', async () => {
  await switchToGoogle()
  vi.stubEnv('GOOGLE_WORKSPACE_SERVICE_ACCOUNT', 'other@offline-project.iam.gserviceaccount.com')
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: false, google: null })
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
  await expect(publish(initial, cutover)).rejects.toThrow('Cutover requires the active staff continuity check.')
  const trial = await publish(initial, continuity())
  await expect(publish(initial, cutover)).rejects.toThrow('Unexpected staff release revision.')
  const revision = await publish(trial, cutover)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: false, google: productionWorkspace })
  expect(await staffPasswordAllowed(payload)).toBe(false)
  await expect(publish(revision, baseline)).rejects.toThrow('Production staff require Google.')
  await expect(publish(revision, continuity())).rejects.toThrow('Production staff require Google.')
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
  await expect(publish(null, continuity())).rejects.toThrow('Staff continuity requires the approved release.')
  const initial = await publish(null, baseline)
  await expect(publish(initial, { ...continuity(), expiresAt: now })).rejects.toThrow(
    'Invalid staff continuity window.',
  )
  await expect(publish(initial, { ...continuity(), expiresAt: now + 1800001 })).rejects.toThrow(
    'Invalid staff continuity window.',
  )
  await expect(
    publish(initial, { ...continuity(), release: { ...productionRelease, deployment: 'dpl_other' } }),
  ).rejects.toThrow('Staff continuity requires the approved release.')
  await expect(
    publish(initial, {
      ...continuity(),
      workspace: { ...productionWorkspace, authOrigin: 'https://other.supabase.co' },
    }),
  ).rejects.toThrow('Unexpected Workspace provider.')
  staffById.mockResolvedValueOnce({ role: 'support', supabaseUserId: production.auth.user.id })
  await expect(publish(initial, continuity())).rejects.toThrow('Staff continuity requires the existing administrator.')
  const trial = await publish(initial, { ...continuity(), expiresAt: now + 1800000 })
  staffById.mockResolvedValueOnce({ role: 'admin', supabaseUserId: randomUUID() })
  await expect(publish(trial, cutover)).rejects.toThrow('Staff continuity requires the existing administrator.')
  await expect(
    publish(trial, {
      ...cutover,
      workspace: { ...productionWorkspace, serviceAccount: 'other@offline-project.iam.gserviceaccount.com' },
    }),
  ).rejects.toThrow('Cutover requires the active staff continuity check.')
  vi.setSystemTime(now + 1800000)
  await expect(publish(trial, cutover)).rejects.toThrow('Cutover requires the active staff continuity check.')
  expect(await staffPasswordAllowed(payload)).toBe(true)
})

it.each(['continuity', 'google-only'] as const)(
  'rolls back %s if the trial expires during publication',
  async (phase) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const initial = await publish(null, baseline)
    const trial = { ...continuity(), expiresAt: Date.now() + 1 }
    const switching = phase === 'google-only'
    const revision = switching ? await publish(initial, trial) : initial
    beforeCreate.mockImplementation((key: string) => {
      if (key.endsWith(switching ? ':cutover' : ':current')) vi.setSystemTime(trial.expiresAt)
    })

    await expect(publish(revision, switching ? cutover : trial)).rejects.toThrow(
      switching ? 'Cutover requires the active staff continuity check.' : 'Invalid staff continuity window.',
    )
    expect(await readStaffRelease(payload)).toEqual({ revision, decision: switching ? trial : baseline })
    expect(await staffLoginMethods(payload, headers)).toEqual({ password: true, google: null })
  },
)

it('rebinds a later release to Google only and removes access for the retired deployment', async () => {
  const revision = await switchToGoogle()
  const next = { ...productionRelease, deployment: 'dpl_next' }
  const rebound = await publish(revision, { ...cutover, release: next })
  expect(await staffLoginMethods(payload, headers)).toEqual({ password: false, google: null })
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', next.deployment)
  expect(await staffLoginMethods(payload, headers)).toMatchObject({ password: false, google: productionWorkspace })
  await expect(publish(rebound, baseline)).rejects.toThrow()
})

it('cannot rebind an approved release to another identity provider', async () => {
  const initial = await publish(null, baseline)
  const release = { ...productionRelease, authOrigin: 'https://other.supabase.co' }
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', release.authOrigin)
  await expect(publish(initial, { ...baseline, release })).rejects.toThrow('Unexpected staff identity provider.')
})

it('does not renew a previous Google approval during a later trial', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const initial = await publish(null, baseline)
  const trial = await publish(initial, continuity())
  expect((await signIn()).status).toBe(200)
  vi.advanceTimersByTime(1800000)
  await publish(trial, continuity())
  const user = { ...production.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
  const request = new Headers(headers)
  request.set('x-vercel-oidc-token', await production.rotateWorkloadIdentity())
  expect(await workspaceApproval(payload, request)!(user, production.sessionId)).toBeNull()
  expect(production.calls.directory).toBe(5)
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

it.each(['development', 'preview'] as const)(
  'never offers %s staff passwords on the production host',
  async (target) => {
    const provider = await workspaceProvider(randomUUID(), 'staff@findmydoc.eu', target)
    provider.install()
    const local = new Headers({ host: new URL(provider.origin).host })
    expect(await staffPasswordAllowed(payload, local)).toBe(true)
    expect(await staffLoginMethods(payload, local)).toMatchObject({ password: true, google: { environment: target } })
    expect(await staffPasswordAllowed(payload, headers)).toBe(false)
    expect(await staffLoginMethods(payload, headers)).toEqual({ password: false, google: null })
  },
)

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

it.each(['id', 'subject'] as const)(
  'rejects existing and new trial sessions after rebinding the administrator %s',
  async (field) => {
    const initial = await publish(null, baseline)
    const trial = await publish(initial, continuity())
    expect((await signIn()).status).toBe(200)
    const user = { ...production.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
    const check = () => workspaceApproval(payload, headers)!(user, production.sessionId)
    expect(await check()).toMatchObject({ staffId: 72, role: 'admin' })
    const admin = field === 'id' ? { id: 73, subject: user.id } : { id: 72, subject: randomUUID() }
    staffById.mockResolvedValueOnce({ ...admin, role: 'admin', supabaseUserId: admin.subject })
    await publish(trial, { ...continuity(), admin })
    expect(await check()).toBeNull()
    expect((await signIn()).status).toBe(403)
    expect(production.calls.directory).toBe(5)
  },
)

it('denies the current trial grant when the window expires while reading the session', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const initial = await publish(null, baseline)
  const trial = continuity()
  await publish(initial, trial)
  expect((await signIn()).status).toBe(200)
  const user = { ...production.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
  const find = payload.find.bind(payload)
  let reads = 0
  const queries = vi.spyOn(payload, 'find').mockImplementation((input) => {
    if (++reads === 2) vi.setSystemTime(trial.expiresAt)
    return find(input)
  })
  try {
    expect(await workspaceApproval(payload, headers)!(user, production.sessionId)).toBeNull()
    expect(reads).toBeGreaterThan(1)
  } finally {
    queries.mockRestore()
  }
})

it.each(['suspended', 'removed', 'downgraded'] as const)(
  'revokes earlier trial sessions when the administrator is %s without changing the existing staff account',
  async (change) => {
    const initial = await publish(null, baseline)
    await publish(initial, continuity())
    expect((await signIn()).status).toBe(200)
    const user = { ...production.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
    const check = () => workspaceApproval(payload, headers)!(user, production.sessionId)
    expect(await check()).toMatchObject({ staffId: 72, role: 'admin' })
    if (change === 'suspended') production.account.suspended = true
    if (change === 'removed') production.groups.set(production.roleGroups.admin, { members: [] })
    if (change === 'downgraded') production.groups.set(production.roleGroups.support, { members: [production.direct] })
    expect((await signIn()).status).toBe(403)
    expect(await check()).toBeNull()
    expect(await staffPasswordAllowed(payload)).toBe(true)
    expect(payload.update).not.toHaveBeenCalled()
  },
)

it('cannot install a different staff member or a different role during the Google trial', async () => {
  const initial = await publish(null, baseline)
  await publish(initial, continuity())
  const identity = { id: 72, role: 'admin', supabaseUserId: production.auth.user.id, email: production.auth.user.email }
  for (const drift of [{ id: 71 }, { role: 'support' }]) {
    staffLookup.mockResolvedValueOnce({ ...identity, ...drift })
    expect((await signIn()).status).toBe(403)
  }
  production.auth.user.app_metadata = { provider: 'google', providers: ['google'] }
  expect((await signIn()).status).toBe(403)
  expect(production.calls).toMatchObject({ updates: 0, directory: 0 })
  expect(cookie.mock.calls.length).toBe(0)
})

function login(account: ReturnType<typeof production.registerAlias>, allowedUserTypes: string[]) {
  return passwordLogin(
    new NextRequest(production.origin + '/api/auth/login', {
      method: 'POST',
      headers: { origin: production.origin, host: 'findmydoc.eu', 'content-type': 'application/json' },
      body: JSON.stringify({ ...account, allowedUserTypes }),
    }),
  )
}

it.each([['platform'], ['patient'], ['platform', 'patient']])(
  'does not replace a Google session with a rejected password attempt through %s',
  async (...allowedTypes) => {
    await switchToGoogle()
    const account = production.registerAlias(production.auth.user.email, production.auth.user.id, 'platform')
    const result = await login(account, allowedTypes)
    expect(result.status).toBe(403)
    expect(await result.text()).not.toContain(account.email)
    expect(cookie.mock.calls.length).toBe(0)
    expect(production.calls.revocations).toBe(allowedTypes.includes('patient') ? 1 : 0)
    expect(production.calls.unexpected).toBe(0)
  },
)

it('retains the production password flow until cutover and accepts the patient form afterwards', async () => {
  const initial = await publish(null, baseline)
  const staff = production.registerAlias(production.auth.user.email, production.auth.user.id, 'platform')
  expect((await login(staff, ['platform'])).status).toBe(200)
  expect(cookie).toHaveBeenCalled()
  cookie.mockReset()
  const trial = await publish(initial, continuity())
  await publish(trial, cutover)
  const patient = production.registerAlias('patient@example.test', randomUUID(), 'patient')
  const response = await login(patient, ['patient'])
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ success: true, redirectUrl: '/patient/inquiries' })
  expect(cookie).toHaveBeenCalled()
})

it('rejects a wrong account type even while both account types can still use passwords', async () => {
  await publish(null, baseline)
  const staff = production.registerAlias(production.auth.user.email, production.auth.user.id, 'platform')
  const patient = production.registerAlias('patient@example.test', randomUUID(), 'patient')
  expect((await login(staff, ['patient'])).status).toBe(403)
  expect((await login(patient, ['platform'])).status).toBe(403)
  expect(cookie.mock.calls.length).toBe(0)
  expect(production.calls.revocations).toBe(2)
})

it('cannot publish the trial session when the time window ends during Directory verification', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const initial = await publish(null, baseline)
  const trial = { ...continuity(), expiresAt: Date.now() + 30000 }
  await publish(initial, trial)
  const transport = globalThis.fetch
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    const result = await transport(...args)
    if (production.calls.directory === 5) vi.setSystemTime(trial.expiresAt)
    return result
  })
  expect((await signIn()).status).toBe(403)
  expect(production.calls.directory).toBe(5)
  expect(cookie.mock.calls.length).toBe(0)
  expect(await staffPasswordAllowed(payload, headers)).toBe(true)
})
