import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  handleEndpoints,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { POST } from '@/app/api/auth/workspace/route'
import { POST as loginWithPassword } from '@/app/api/auth/login/route'
import { signOutAction } from '@/app/(frontend)/logout/signOutAction'
import { loadPageRoute } from '@/app/(frontend)/_data/loadPageRoute'
import { proxy } from '@/proxy'
import { PUBLIC_SITE_MODE_REQUEST_HEADER, TEMPORARY_LANDING_MODE_REQUEST_HEADER } from '@/features/temporaryLandingMode'
import { currentCopyAuthor } from '@/features/uiCopy/author/session'
import type { PlatformStaff } from '@/payload-types'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import { createPublicClinicFixture } from '../fixtures/createPublicClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { asClinicScopedPayloadUser } from '../fixtures/testUsers'
import { buildRichText } from '../fixtures/richText'
import {
  previewOrigin,
  workspaceClient,
  workspaceOrigin as developmentOrigin,
  workspaceProvider,
} from '../fixtures/workspaceSignIn'

vi.mock('payload', async (importOriginal) => {
  const payload = await importOriginal<typeof import('payload')>()
  return { ...payload, commitTransaction: vi.fn(payload.commitTransaction) }
})
const requestHeaders = vi.hoisted(() => new Headers())
vi.mock('@/posthog/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/posthog/api')>()),
  identifyPostHogActor: vi.fn(),
}))
const browser = vi.hoisted(() => new Map<string, string>())
vi.mock('@/features/temporaryLandingMode/resolver', () => ({ resolveHoldingMode: async () => ({ mode: 'holding' }) }))
vi.mock('next/headers.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/headers.js')>()),
  draftMode: async () => ({ isEnabled: true }),
  headers: async () => new Headers(requestHeaders),
  cookies: async () => ({
    getAll: () => Array.from(browser, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => (value ? browser.set(name, value) : browser.delete(name)),
  }),
}))

describe.each(['development', 'preview'] as const)('Workspace sign-in and staff access in %s', (target) => {
  const workspaceOrigin = target === 'preview' ? previewOrigin : developmentOrigin
  async function request(
    body: unknown,
    cookie?: string,
    origin = workspaceOrigin,
    destinationOrigin = workspaceOrigin,
  ) {
    const response = await POST(
      new NextRequest(destinationOrigin + '/api/auth/workspace', {
        method: 'POST',
        headers: {
          ...Object.fromEntries(requestHeaders),
          origin,
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    )
    expect(response.headers.get('cache-control')).toContain('no-store')
    return response
  }

  const bearer = (value: string) =>
    new Headers({ ...Object.fromEntries(requestHeaders), Authorization: 'Bearer ' + value })

  let payload: Payload
  let staff: PlatformStaff
  let provider: Awaited<ReturnType<typeof workspaceProvider>>
  const subject = randomUUID()
  const email = 'workspace-' + subject + '@findmydoc.eu'

  beforeAll(async () => {
    payload = await getPayload({ config })
    staff = await payload.create({
      collection: 'platformStaff',
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true },
      data: { firstName: 'Google', lastName: 'Staff', email, role: 'admin', supabaseUserId: subject },
    })
  })

  function installProvider(next: typeof provider) {
    requestHeaders.set('host', new URL(next.origin).host)
    if (next.origin === previewOrigin) requestHeaders.set('x-vercel-oidc-token', next.oidc)
    else requestHeaders.delete('x-vercel-oidc-token')
    next.install()
    return next
  }

  beforeEach(async () => {
    browser.clear()
    provider = installProvider(await workspaceProvider(subject, email, target))
  })

  afterEach(() => {
    requestHeaders.delete('host')
    requestHeaders.delete('x-forwarded-host')
    requestHeaders.delete('x-vercel-oidc-token')
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    browser.clear()
  })

  afterAll(async () => {
    if (staff) await payload.delete({ collection: 'platformStaff', id: staff.id, overrideAccess: true })
  })

  async function prepare(overrides: Record<string, unknown> = {}) {
    const start = await request({ action: 'start' })
    expect(start.status).toBe(200)
    const result = await start.json()
    expect(result).toEqual({ clientId: workspaceClient, nonce: expect.stringMatching(/^[a-f0-9]{64}$/) })
    const challenge = start.headers.get('set-cookie')
    expect(challenge).toMatch(/HttpOnly/i)
    expect(challenge).toMatch(/SameSite=Strict/i)
    expect(challenge?.includes('; Secure')).toBe(target === 'preview')
    const credential = await provider.google(result.nonce, overrides)
    provider.auth.idToken = credential
    return { cookie: challenge!.split(';')[0], body: { action: 'complete', credential } }
  }

  async function signIn() {
    const attempt = await prepare()
    const result = await request(attempt.body, attempt.cookie)
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ ok: true })
    expect(browser.size).toBeGreaterThan(0)
    return attempt
  }

  const readOperation = (path: string, headers: Headers) =>
    handleEndpoints({
      config,
      request: new Request(workspaceOrigin + '/api/' + path, { headers }),
    })
  const readStaff = (headers: Headers) => readOperation('platformStaff/' + staff.id, headers)
  const principal = async (headers: Headers) => (await payload.auth({ headers })).user
  const stored = () => payload.findByID({ collection: 'platformStaff', id: staff.id, depth: 0, overrideAccess: true })

  const staffFor = (id: string) =>
    payload.find({
      collection: 'platformStaff',
      where: { supabaseUserId: { equals: id } },
      depth: 0,
      overrideAccess: true,
    })

  async function firstGoogleSignIn(id: string, primary = 'new-' + id + '@findmydoc.eu') {
    provider = installProvider(await workspaceProvider(id, primary, target))
    provider.auth.user.app_metadata = { provider: 'google', providers: ['google'] }
  }

  async function whileStaffWritePending<T>(compete: () => Promise<T>, key = 'subject') {
    let release!: () => void
    const proceed = new Promise<void>((resolve) => {
      release = resolve
    })
    const create = payload.create.bind(payload)
    let writing = false
    let competing = false
    const writes = vi.spyOn(payload, 'create').mockImplementation(async (input) => {
      if (
        writing &&
        input.collection === 'payload-kv' &&
        'key' in input.data &&
        input.data.key?.includes(':binding:' + key + ':')
      )
        competing = true
      const saved = await create(input)
      if (input.collection === 'platformStaff' && !writing) {
        writing = true
        await proceed
      }
      return saved
    })
    const first = await prepare()
    const pending = request(first.body, first.cookie)
    try {
      await vi.waitFor(() => expect(writing).toBe(true), { timeout: 3000 })
      const other = compete()
        .then(
          (result) => ({ result }),
          (error: unknown) => ({ error }),
        )
        .finally(() => {
          competing = true
        })
      await vi.waitFor(() => expect(competing).toBe(true), { timeout: 3000 })
      release()
      return { initial: await pending, other: await other }
    } finally {
      release()
      await pending
      writes.mockRestore()
    }
  }

  it('converges on one principal when a second session arrives during the first write', async () => {
    const id = randomUUID()
    await firstGoogleSignIn(id)
    try {
      const { initial, other } = await whileStaffWritePending(async () => {
        const second = await prepare()
        provider.auth.sessions.set(second.body.credential, provider.secondSession)
        return request(second.body, second.cookie)
      })
      expect(initial.status).toBe(200)
      expect(other).toMatchObject({ result: { status: 200 } })
      const { docs } = await staffFor(id)
      expect(docs).toHaveLength(1)
      expect(provider.calls.updates).toBe(1)
      for (const session of [provider.sessionId, provider.secondSession])
        expect(await principal(bearer(await provider.session(session)))).toMatchObject({
          id: docs[0]!.id,
          role: 'admin',
        })
    } finally {
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { equals: id } },
        overrideAccess: true,
      })
    }
  })

  it.each([
    { roles: ['support'], role: 'support' },
    { roles: ['content-manager'], role: 'content-manager' },
    { roles: ['admin'], role: 'admin' },
    { roles: ['admin', 'support'], role: 'support' },
    { roles: ['admin', 'content-manager'], role: 'content-manager' },
  ] as const)('provisions one $role principal for $roles and reuses it with a new session', async ({ role, roles }) => {
    const id = randomUUID()
    await firstGoogleSignIn(id)
    try {
      const { groups, roleGroups, direct, auth } = provider
      groups.set(roleGroups.admin, { members: [] })
      for (const match of roles) groups.set(roleGroups[match], { members: [direct] })
      const unapproved = bearer(await provider.session(randomUUID()))
      expect(await principal(unapproved)).toBeNull()
      await signIn()
      const { docs } = await staffFor(id)
      expect(docs).toHaveLength(1)
      expect(docs[0]).toMatchObject({ email: auth.user.email, role, capabilities: [], supabaseUserId: id })
      const account = { collection: 'platformStaff', id: docs[0]!.id, role }
      expect((await openHoldingPreview('/admin/account')).status).toBe(200)
      const signedIn = await payload.auth({ headers: browserHeaders() })
      expect(signedIn.user).toMatchObject(account)
      expect(signedIn.permissions.canAccessAdmin).toBe(true)
      expect((await readStaff(bearer(auth.lastToken))).status).toBe(200)
      expect(await principal(unapproved)).toBeNull()
      await logout()
      const signedOut = await payload.auth({ headers: browserHeaders() })
      expect(signedOut.user).toBeNull()
      expect(signedOut.permissions.canAccessAdmin).not.toBe(true)
      const next = await prepare()
      auth.sessions.set(next.body.credential, provider.secondSession)
      expect((await request(next.body, next.cookie)).status).toBe(200)
      expect(await principal(bearer(await provider.session(provider.secondSession)))).toMatchObject(account)
      expect((await staffFor(id)).docs).toEqual(docs)
      expect(provider.calls).toMatchObject({ updates: 1, login: 2, unexpected: 0 })
    } finally {
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { equals: id } },
        overrideAccess: true,
      })
    }
  })

  it('rechecks a newly provisioned principal and reuses it without cleared capabilities on return', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const id = randomUUID()
    await firstGoogleSignIn(id)
    const advance = async () => {
      vi.advanceTimersByTime(1_800_000)
      const workload = await provider.rotateWorkloadIdentity()
      if (target === 'preview') requestHeaders.set('x-vercel-oidc-token', workload)
    }
    try {
      await signIn()
      const { docs } = await staffFor(id)
      expect(docs).toHaveLength(1)
      const account = { collection: 'platformStaff', id: docs[0]!.id, role: 'admin' }
      expect(await principal(new Headers(requestHeaders))).toMatchObject({ ...account, capabilities: [] })
      await payload.update({
        collection: 'platformStaff',
        id: account.id,
        context: { trustedPlatformStaffOps: true },
        data: { capabilities: ['conversation-moderation'] },
      })
      await advance()
      expect(await principal(new Headers(requestHeaders))).toMatchObject({
        ...account,
        capabilities: ['conversation-moderation'],
      })
      expect(provider.calls.credentials).toBe(4)
      browser.clear()
      await advance()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      expect(await principal(bearer(await provider.session()))).toBeNull()
      expect((await staffFor(id)).docs).toMatchObject([{ id: account.id, capabilities: [] }])
      provider.groups.set(provider.roleGroups.admin, { members: [provider.direct] })
      expect(await principal(bearer(await provider.session()))).toBeNull()
      const next = await prepare()
      provider.auth.sessions.set(next.body.credential, provider.secondSession)
      expect((await request(next.body, next.cookie)).status).toBe(200)
      expect(await principal(new Headers(requestHeaders))).toMatchObject({ ...account, capabilities: [] })
      expect(await principal(bearer(await provider.session()))).toBeNull()
      expect((await staffFor(id)).docs).toMatchObject([{ id: account.id, capabilities: [] }])
      expect(provider.calls).toMatchObject({ updates: 1, login: 2, credentials: 8, unexpected: 0 })
    } finally {
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { equals: id } },
        overrideAccess: true,
      })
    }
  })

  const reserveClinic = (address: string, subject?: string, req?: PayloadRequest) =>
    payload.create({
      collection: 'clinicStaff',
      context: { skipClinicStaffAuthSync: true },
      data: { firstName: 'Clinic', lastName: 'Staff', email: address, supabaseUserId: subject, status: 'pending' },
      overrideAccess: true,
      req,
    })

  it.each([
    'lost classification reply',
    'rolled back write',
    'replaced transaction',
    'failed commit',
    'lost commit reply',
    'failed approval',
    'lost approval reply',
    'cookie write',
  ] as const)('recovers securely on a new session after a %s', async (failure) => {
    const id = randomUUID()
    await firstGoogleSignIn(id)
    const foreign = await createLocalReq({}, payload)
    const otherAddress = 'reserved-' + id + '@findmydoc.eu'
    const committed = ['lost commit reply', 'failed approval', 'lost approval reply', 'cookie write'].includes(failure)
    let fault = false
    const fail = (): never => {
      fault = true
      throw new Error('Synthetic first sign-in failure')
    }
    const network = globalThis.fetch
    if (failure === 'lost classification reply') {
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await network(input, init)
        if (new Request(input, init).method !== 'PUT') return response
        fault = true
        return new Response(null, { status: 503 })
      })
    }
    if (failure === 'cookie write') vi.spyOn(browser, 'set').mockImplementationOnce(fail)
    if (failure === 'failed commit' || failure === 'lost commit reply') {
      const actual = await vi.importActual<typeof import('payload')>('payload')
      vi.mocked(commitTransaction).mockImplementationOnce(async (req) => {
        if (failure === 'lost commit reply') await actual.commitTransaction(req)
        fail()
      })
    }
    if (failure === 'replaced transaction') {
      expect(await initTransaction(foreign)).toBe(true)
      await reserveClinic(otherAddress, undefined, foreign)
    }
    const create = payload.create.bind(payload)
    const writes = vi.spyOn(payload, 'create').mockImplementation(async (input) => {
      const approval = input.collection === 'payload-kv' && 'key' in input.data && input.data.key?.includes(':session:')
      if (approval && failure === 'failed approval') fail()
      const saved = await create(input)
      if (input.collection === 'platformStaff') {
        if (failure === 'rolled back write') fail()
        if (failure === 'replaced transaction' && input.req) {
          input.req.transactionID = foreign.transactionID
          fault = true
        }
      }
      if (approval && failure === 'lost approval reply') fail()
      return saved
    })
    try {
      const first = await prepare()
      expect((await request(first.body, first.cookie)).ok).toBe(false)
      expect(fault).toBe(true)
      expect(browser.size).toBe(0)
      writes.mockRestore()
      vi.stubGlobal('fetch', network)
      if (failure === 'replaced transaction') {
        await commitTransaction(foreign)
        expect(
          (await payload.find({ collection: 'clinicStaff', where: { email: { equals: otherAddress } } })).docs,
        ).toHaveLength(1)
      }
      const rejected = bearer(provider.auth.lastToken)
      expect(await principal(rejected)).toBeNull()
      const previous = (await staffFor(id)).docs
      expect(previous).toHaveLength(committed ? 1 : 0)
      const next = await prepare()
      provider.auth.sessions.set(next.body.credential, provider.secondSession)
      expect((await request(next.body, next.cookie)).status).toBe(200)
      const { docs } = await staffFor(id)
      expect(docs).toHaveLength(1)
      if (committed) expect(docs).toEqual(previous)
      expect(docs[0]).toMatchObject({ role: 'admin', capabilities: [], supabaseUserId: id })
      expect(await principal(new Headers(requestHeaders))).toMatchObject({ id: docs[0]!.id, role: 'admin' })
      expect(await principal(rejected)).toBeNull()
      expect(provider.calls).toMatchObject({ updates: 1, revocations: 1, login: 2 })
    } finally {
      if (foreign.transactionID) await killTransaction(foreign)
      if (failure === 'replaced transaction')
        await payload.delete({
          collection: 'clinicStaff',
          where: { email: { equals: otherAddress } },
          overrideAccess: true,
        })
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { equals: id } },
        overrideAccess: true,
      })
    }
  })

  it.each([
    'patient',
    'clinic',
    'empty',
    'email link',
    'invitation',
    'both specialists',
    'all groups',
    'no role',
    'archived',
    'incomplete',
  ] as const)('makes no staff binding for a new Google account with %s evidence', async (reason) => {
    const id = randomUUID()
    await firstGoogleSignIn(id)
    const { auth, groups, roleGroups, direct, account } = provider
    if (reason === 'patient' || reason === 'clinic') auth.user.app_metadata.user_type = reason
    if (reason === 'empty') auth.user.app_metadata.user_type = ''
    if (reason === 'email link') auth.user.app_metadata.providers = ['email', 'google']
    if (reason === 'invitation') auth.user.app_metadata.onboarding_key = 'pending'
    if (reason === 'both specialists' || reason === 'all groups') {
      if (reason === 'both specialists') groups.set(roleGroups.admin, { members: [] })
      groups.set(roleGroups.support, { members: [direct] })
      groups.set(roleGroups['content-manager'], { members: [direct] })
    }
    if (reason === 'no role') groups.set(roleGroups.admin, { members: [] })
    if (reason === 'archived') account.archived = true
    if (reason === 'incomplete') groups.set(roleGroups.support, {})
    const { body, cookie } = await prepare()
    expect((await request(body, cookie)).status).toBe(403)
    expect(provider.calls).toMatchObject({ updates: 0, revocations: 1 })
    expect((await staffFor(id)).docs).toHaveLength(0)
    expect(await principal(bearer(auth.lastToken))).toBeNull()
    expect(browser.size).toBe(0)
  })

  it('refuses to create staff after the underlying transaction has been rolled back', async () => {
    const id = randomUUID()
    await firstGoogleSignIn(id)
    const create = payload.create.bind(payload)
    let aborted = false
    vi.spyOn(payload, 'create').mockImplementation(async (input) => {
      if (input.collection === 'platformStaff') {
        const transactionID = await input.req?.transactionID
        if (!transactionID) throw new Error('Expected the new staff transaction')
        await killTransaction(await createLocalReq({ req: { transactionID } }, payload))
        aborted = true
      }
      return create(input)
    })
    try {
      const { body, cookie } = await prepare()
      expect((await request(body, cookie)).ok).toBe(false)
      expect(aborted).toBe(true)
      expect(browser.size).toBe(0)
      expect((await staffFor(id)).docs).toHaveLength(0)
      expect(await principal(bearer(provider.auth.lastToken))).toBeNull()
    } finally {
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { equals: id } },
        overrideAccess: true,
      })
    }
  })

  describe.each(['reserved address', 'different subject', 'same subject'] as const)(
    'clinic conflict with %s',
    (conflict) => {
      const key = conflict === 'same subject' ? 'subject' : 'email'
      function reservation(id: string) {
        const email = provider.auth.user.email
        return {
          address: key === 'email' ? email.toUpperCase() : 'other-' + email,
          subject: conflict === 'reserved address' ? undefined : conflict === 'different subject' ? randomUUID() : id,
        }
      }

      it('refuses the competing clinic write while the staff binding is uncommitted', async () => {
        const id = randomUUID()
        await firstGoogleSignIn(id)
        const { address, subject } = reservation(id)
        try {
          const { initial, other } = await whileStaffWritePending(() => reserveClinic(address, subject), key)
          expect(initial.status).toBe(200)
          expect(other).toHaveProperty('error')
          expect(
            (await payload.find({ collection: 'clinicStaff', where: { email: { equals: address } } })).docs,
          ).toHaveLength(0)
          const { docs } = await staffFor(id)
          expect(docs).toHaveLength(1)
          expect(await principal(bearer(provider.auth.lastToken))).toMatchObject({ id: docs[0]!.id })
        } finally {
          await payload.delete({
            collection: 'clinicStaff',
            where: { email: { equals: address } },
            overrideAccess: true,
          })
          await payload.delete({
            collection: 'platformStaff',
            where: { supabaseUserId: { equals: id } },
            overrideAccess: true,
          })
        }
      })

      it('preserves the uncommitted clinic reservation and withholds staff access', async () => {
        const id = randomUUID()
        await firstGoogleSignIn(id)
        const { address, subject } = reservation(id)
        const req = await createLocalReq({}, payload)
        expect(await initTransaction(req)).toBe(true)
        try {
          const clinic = await reserveClinic(address, subject, req)
          const { body, cookie } = await prepare()
          const writes = vi.spyOn(payload, 'create')
          const signIn = request(body, cookie)
          await vi.waitFor(
            () => {
              expect(
                writes.mock.calls.some(
                  ([input]) =>
                    input.collection === 'payload-kv' &&
                    'key' in input.data &&
                    input.data.key?.includes(':binding:' + key + ':'),
                ),
              ).toBe(true)
            },
            { timeout: 3000 },
          )
          await commitTransaction(req)
          expect((await signIn).status).toBe(403)
          expect(provider.calls).toMatchObject({ updates: 0, revocations: 1 })
          expect((await staffFor(id)).docs).toHaveLength(0)
          expect(await principal(bearer(provider.auth.lastToken))).toBeNull()
          expect((await payload.findByID({ collection: 'clinicStaff', id: clinic.id })).supabaseUserId).toBe(
            subject ?? null,
          )
        } finally {
          if (req.transactionID) await killTransaction(req)
          await payload.delete({
            collection: 'clinicStaff',
            where: { email: { equals: address } },
            overrideAccess: true,
          })
          await payload.delete({
            collection: 'platformStaff',
            where: { supabaseUserId: { equals: id } },
            overrideAccess: true,
          })
        }
      })
    },
  )

  it('rejects challenges, extensions and live sessions issued in the other environment', async () => {
    await signIn()
    const pending = await prepare()
    const nonce = JSON.parse(Buffer.from(pending.body.credential.split('.')[1]!, 'base64url').toString('utf8')).nonce
    const other = await workspaceProvider(subject, email, target === 'development' ? 'preview' : 'development')
    installProvider(other)
    other.auth.idToken = pending.body.credential
    const replay = (body: unknown) => request(body, pending.cookie, other.origin, other.origin)
    expect(await principal(bearer(await other.session(provider.sessionId)))).toBeNull()
    expect((await replay({ action: 'extend', nonce })).status).toBe(403)
    expect((await replay(pending.body)).status).toBe(403)
    expect(other.calls).toMatchObject({ login: 0, directory: 0 })
  })

  it('requires the original host on Google login and every cookie or bearer request', async () => {
    await signIn()
    const token = await provider.session()
    for (const host of ['other.invalid', undefined]) {
      if (host) requestHeaders.set('host', host)
      else requestHeaders.delete('host')
      requestHeaders.set('x-forwarded-host', new URL(workspaceOrigin).host)
      expect(await principal(new Headers(requestHeaders))).toBeNull()
      expect(await principal(bearer(token))).toBeNull()
      expect((await request({ action: 'start' })).ok).toBe(false)
    }
    requestHeaders.delete('x-forwarded-host')
    requestHeaders.set('host', new URL(workspaceOrigin).host)
    expect(await principal(bearer(token))).toMatchObject({ id: staff.id })
  })

  it('approves only the verified session and preserves the existing staff identity and permissions', async () => {
    const initial = await stored()
    await signIn()
    expect(provider.calls).toMatchObject({ directory: 5, credentials: 2, login: 1, unexpected: 0 })
    expect(await principal(new Headers(requestHeaders))).toMatchObject({
      collection: 'platformStaff',
      id: staff.id,
      role: 'admin',
    })
    const refreshed = await provider.session()
    expect(refreshed).not.toBe(provider.auth.lastToken)
    const allowed = await readStaff(bearer(refreshed))
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toMatchObject({ id: staff.id, role: 'admin' })
    const rejected = await handleEndpoints({
      config,
      request: new Request(workspaceOrigin + '/api/platformStaff', {
        method: 'POST',
        headers: {
          ...Object.fromEntries(requestHeaders),
          authorization: 'Bearer ' + refreshed,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          firstName: 'New',
          lastName: 'Staff',
          email: 'other-' + subject + '@findmydoc.eu',
          role: 'admin',
          supabaseUserId: randomUUID(),
        }),
      }),
    })
    expect([401, 403]).toContain(rejected.status)
    const unapproved = bearer(await provider.session(provider.secondSession))
    expect(await principal(unapproved)).toBeNull()
    expect([401, 403, 404]).toContain((await readStaff(unapproved)).status)
    expect(await stored()).toEqual(initial)
    expect(provider.calls.directory).toBe(5)
  })

  it('keeps the existing staff member as the author of a draft after Google sign-in', async () => {
    const post = await payload.create({
      collection: 'posts',
      context: { disableRevalidate: true },
      draft: true,
      depth: 0,
      data: {
        _status: 'draft',
        authors: [staff.id],
        content: buildRichText('Draft body'),
        excerpt: 'Draft summary',
        slug: 'workspace-' + subject,
        title: 'Staff draft',
      },
    })
    try {
      expect(post.authors).toEqual([staff.id])
      await signIn()
      const response = await handleEndpoints({
        config,
        request: new Request(workspaceOrigin + '/api/posts/' + post.id + '?draft=true&depth=0', {
          headers: bearer(await provider.session()),
        }),
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ id: post.id, authors: [staff.id] })
    } finally {
      await payload.delete({ collection: 'posts', id: post.id, context: { disableRevalidate: true } })
    }
  })

  function browserHeaders() {
    const cookie = Array.from(browser, ([name, value]) => name + '=' + value).join('; ')
    return new Headers({ ...Object.fromEntries(requestHeaders), cookie })
  }

  function openHoldingPreview(path = '/staff-draft-preview') {
    return proxy(new NextRequest(workspaceOrigin + path, { headers: browserHeaders() }))
  }

  it('uses only the Payload grant lookup for an Admin page in Holding mode', async () => {
    await signIn()
    const reads = vi.spyOn(payload, 'find')
    const grants = () => reads.mock.calls.filter(([query]) => query.collection === 'payload-kv')
    expect((await openHoldingPreview('/admin/account')).status).toBe(200)
    expect(grants()).toHaveLength(0)
    expect(await principal(new Headers(requestHeaders))).toMatchObject({ collection: 'platformStaff', id: staff.id })
    expect(grants()).toHaveLength(1)
    expect(provider.calls.directory).toBe(5)
  })

  it('keeps a copied draft cookie and a Holding URL subject to the live session deadline', async () => {
    const slug = 'staff-draft-' + randomUUID()
    const page = await payload.create({
      collection: 'pages',
      locale: 'en',
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
      data: {
        title: slug,
        slug,
        generateSlug: false,
        layout: [{ blockType: 'content', columns: [{ size: 'full', richText: buildRichText(slug) }] }],
        _status: 'draft',
      },
    })
    const preview = () => loadPageRoute(['en', slug], 'en')
    const holding = async () => {
      const response = await openHoldingPreview('/en/' + slug)
      expect(response.status).toBe(200)
      expect(response.headers.get('x-middleware-request-' + PUBLIC_SITE_MODE_REQUEST_HEADER)).toBe('holding')
      expect(response.headers.get('x-middleware-request-' + TEMPORARY_LANDING_MODE_REQUEST_HEADER)).toBeNull()
    }
    try {
      vi.useFakeTimers({ toFake: ['Date'] })
      await signIn()
      const visible = { draft: true, route: { page: { id: page.id } } }
      expect(await preview()).toMatchObject(visible)
      const reads = vi.spyOn(payload, 'find')
      await holding()
      expect(reads.mock.calls.filter(([query]) => query.collection === 'payload-kv')).toHaveLength(1)
      vi.advanceTimersByTime(1_800_000)
      expect(await preview()).toMatchObject({ draft: false, route: null })
      expect((await openHoldingPreview('/en/' + slug)).status).toBe(404)
      expect(provider.calls).toMatchObject({ directory: 5, credentials: 2 })
      const workload = await provider.rotateWorkloadIdentity()
      if (target === 'preview') requestHeaders.set('x-vercel-oidc-token', workload)
      await holding()
      expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, login: 1 })
      expect(await preview()).toMatchObject(visible)
      expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, login: 1 })
    } finally {
      await payload.delete({
        collection: 'pages',
        id: page.id,
        locale: 'en',
        overrideAccess: true,
        context: { disableRevalidate: true },
      })
    }
  })

  it('uses one keyed lookup per protected request without repeating Directory or penalizing password sessions', async () => {
    await signIn()
    const accepted = await provider.session()
    const calls = { ...provider.calls }
    const reads = vi.spyOn(payload, 'find')
    const approvals = () =>
      reads.mock.calls.map(([query]) => query).filter((query) => query.collection === 'payload-kv')
    const responses = await Promise.all(Array.from({ length: 20 }, () => readStaff(bearer(accepted))))
    expect(responses.map((r) => r.status)).toEqual(Array(20).fill(200))
    expect(approvals()).toHaveLength(20)
    for (const query of approvals()) {
      expect(query).toMatchObject({
        limit: 2,
        pagination: false,
        where: { key: { in: [expect.any(String), expect.any(String)] } },
      })
      expect(JSON.stringify(query.where)).not.toContain(subject)
      expect(JSON.stringify(query.where)).not.toContain(provider.sessionId)
    }
    const googleCalls = provider.calls.users - calls.users
    reads.mockClear()
    const password = await provider.session(provider.secondSession, 'password')
    const beforePassword = provider.calls.users
    expect((await readStaff(bearer(password))).status).toBe(200)
    expect(approvals()).toHaveLength(0)
    expect(googleCalls).toBe(20 * (provider.calls.users - beforePassword))
    expect(provider.calls).toMatchObject({
      directory: calls.directory,
      credentials: calls.credentials,
      login: calls.login,
      unexpected: 0,
    })
  })

  it('permits editor operations only with the same staff session as the Payload request', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    const user = await principal(headers)
    if (!user) throw new Error('Missing staff user')
    const req = await createLocalReq({ user, req: { headers } }, payload)
    const reads = vi.spyOn(payload, 'find')
    expect(await currentCopyAuthor(req)).toEqual({ subject, session: provider.sessionId })
    req.headers.set('Authorization', 'Bearer ' + (await provider.session(provider.secondSession)))
    expect(await currentCopyAuthor(req)).toBe(401)
    expect(reads.mock.calls.filter(([query]) => query.collection === 'payload-kv')).toHaveLength(0)
  })

  const updateRole = (role: PlatformStaff['role']) =>
    payload.update({
      collection: 'platformStaff',
      id: staff.id,
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true },
      data: { role },
    })

  it.each(['support', 'content-manager'] as const)(
    'preserves %s permissions on direct and editor requests',
    async (role) => {
      try {
        await updateRole(role)
        const initial = await stored()
        provider.groups.set(provider.roleGroups.admin, { members: [] })
        provider.groups.set(provider.roleGroups[role], { members: [provider.direct] })
        await signIn()
        const headers = bearer(await provider.session())
        expect((await readStaff(headers)).status).toBe(200)
        const user = await principal(headers)
        if (!user) throw new Error('Missing staff user')
        expect(user).toMatchObject({ id: staff.id, role })
        const req = await createLocalReq({ user, req: { headers } }, payload)
        if (role === 'support') await expect(currentCopyAuthor(req)).rejects.toMatchObject({ status: 403 })
        else expect(await currentCopyAuthor(req)).toEqual({ subject, session: provider.sessionId })
        const change = await handleEndpoints({
          config,
          request: new Request(workspaceOrigin + '/api/platformStaff/' + staff.id, {
            method: 'PATCH',
            headers: {
              ...Object.fromEntries(requestHeaders),
              authorization: 'Bearer ' + (await provider.session()),
              'content-type': 'application/json',
            },
            body: JSON.stringify({ role: 'admin' }),
          }),
        })
        expect(change.status).toBe(403)
        expect(await stored()).toEqual(initial)
      } finally {
        await updateRole('admin')
      }
    },
  )

  it('extends only the sign-in window, requires a fresh credential and consumes it once across cookie versions', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { cookie, body } = await prepare({ exp: Math.floor(Date.now() / 1000) + 3600 })
    const nonce = JSON.parse(Buffer.from(body.credential.split('.')[1]!, 'base64url').toString('utf8')).nonce
    vi.advanceTimersByTime(240000)
    const extended = await request({ action: 'extend', nonce }, cookie)
    expect(extended.status).toBe(200)
    const nextCookie = extended.headers.get('set-cookie')!.split(';')[0]!
    expect(nextCookie).not.toEqual(cookie)
    vi.advanceTimersByTime(61000)
    expect((await request(body, nextCookie)).status).toBe(403)
    expect(provider.calls.login).toBe(0)
    const credential = await provider.google(nonce)
    provider.auth.idToken = credential
    expect((await request({ ...body, credential }, cookie)).status).toBe(403)
    expect((await request({ ...body, credential }, nextCookie)).status).toBe(200)
    expect((await request({ action: 'extend', nonce }, nextCookie)).status).toBe(403)
    expect((await request({ ...body, credential }, nextCookie)).ok).toBe(false)
    expect(provider.calls.login).toBe(1)
  })

  it('stops using a grant if the current staff role no longer agrees', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    expect(await principal(headers)).toMatchObject({ role: 'admin' })
    try {
      await updateRole('support')
      expect(await principal(headers)).toBeNull()
      expect((await openHoldingPreview()).status).toBe(404)
      expect([401, 403, 404]).toContain((await readStaff(headers)).status)
    } finally {
      await updateRole('admin')
    }
  })

  type Credentials = ReturnType<typeof provider.registerAlias>
  const passwordLogin = (credentials: Credentials) =>
    loginWithPassword(
      new NextRequest(workspaceOrigin + '/api/auth/login', {
        method: 'POST',
        headers: {
          ...Object.fromEntries(requestHeaders),
          origin: workspaceOrigin,
          'content-type': 'application/json',
        },
        body: JSON.stringify(credentials),
      }),
    )
  const active = () => principal(new Headers(requestHeaders))
  const logout = async () => {
    expect(await signOutAction()).toBe(true)
    expect(await active()).toBeNull()
    expect(browser.size).toBe(0)
  }

  it('finds exact primary addresses after a full page of similar aliases without treating underscores as wildcards', async () => {
    const id = randomUUID()
    const primary = 'team_' + id + '@findmydoc.eu'
    const ids = Array.from({ length: 33 }, () => randomUUID())
    const aliases = [...ids.map((_, index) => index + '-' + primary)]
    aliases[0] = primary.replace('_', 'x')
    const trusted = {
      collection: 'platformStaff',
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true },
    } as const
    try {
      for (const [index, address] of aliases.entries())
        await payload.create({ ...trusted, data: { email: address, supabaseUserId: ids[index], role: 'support' } })
      await firstGoogleSignIn(id, primary)
      await signIn()
      const current = (await staffFor(id)).docs[0]!
      expect(current).toMatchObject({ email: primary, role: 'admin' })
      await logout()
      await payload.update({
        ...trusted,
        id: current.id,
        data: { email: primary.toUpperCase(), capabilities: ['conversation-moderation'] },
      })
      const before = (await staffFor(id)).docs[0]!
      provider = installProvider(await workspaceProvider(id, primary, target))
      await signIn()
      expect(await active()).toMatchObject({ id: current.id, role: 'admin', capabilities: ['conversation-moderation'] })
      await logout()
      const other = randomUUID()
      await firstGoogleSignIn(other, primary)
      const { body, cookie } = await prepare()
      expect((await request(body, cookie)).status).toBe(403)
      expect(provider.calls).toMatchObject({ directory: 0, updates: 0 })
      expect((await staffFor(other)).docs).toHaveLength(0)
      expect((await staffFor(id)).docs).toEqual([before])
    } finally {
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { in: [id, ...ids] } },
        overrideAccess: true,
      })
    }
  }, 60000)

  it('lets patients edit their profile without claiming a future Workspace identity', async () => {
    const id = randomUUID()
    const primary = 'staff-' + id + '@findmydoc.eu'
    await firstGoogleSignIn(id, primary)
    const patientId = randomUUID()
    const credentials = provider.registerAlias('patient-' + patientId + '@example.com', patientId, 'patient')
    const patient = await payload.create({
      collection: 'patients',
      data: { firstName: 'Test', lastName: 'Patient', email: credentials.email, supabaseUserId: patientId },
      overrideAccess: true,
    })
    try {
      expect((await passwordLogin(credentials)).status).toBe(200)
      expect(await active()).toMatchObject({ collection: 'patients', id: patient.id })
      const headers = browserHeaders()
      headers.set('content-type', 'application/json')
      const response = await handleEndpoints({
        config,
        request: new Request(workspaceOrigin + '/api/patients/' + patient.id, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ lastName: 'Updated', email: primary, supabaseUserId: id }),
        }),
      })
      expect(response.status).toBe(200)
      const saved = await payload.findByID({ collection: 'patients', id: patient.id, depth: 0, overrideAccess: true })
      expect(saved).toMatchObject({ lastName: 'Updated', email: credentials.email, supabaseUserId: patientId })
      await logout()
      await signIn()
      expect((await staffFor(id)).docs).toMatchObject([{ email: primary, supabaseUserId: id, role: 'admin' }])
    } finally {
      await payload.delete({ collection: 'patients', id: patient.id, overrideAccess: true })
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { equals: id } },
        overrideAccess: true,
      })
    }
  })

  it.each(['patients', 'clinicStaff'] as const)(
    'leaves a conflicting %s account and its classification untouched',
    async (collection) => {
      const id = randomUUID()
      const primary = 'conflict-' + id + '@findmydoc.eu'
      const data = { firstName: 'Existing', lastName: 'User', email: primary.toUpperCase(), supabaseUserId: id }
      const account =
        collection === 'patients'
          ? await payload.create({ collection, data, overrideAccess: true })
          : await reserveClinic(data.email, id)
      const original = await payload.findByID({ collection, id: account.id, depth: 0, overrideAccess: true })
      try {
        for (const [subject, address] of [
          [id, 'other-' + primary],
          [randomUUID(), primary],
        ] as const) {
          await firstGoogleSignIn(subject, address)
          const { body, cookie } = await prepare()
          expect((await request(body, cookie)).status).toBe(403)
          expect(provider.calls).toMatchObject({ directory: 0, updates: 0, revocations: 1 })
          expect((await staffFor(subject)).docs).toHaveLength(0)
          expect(browser.size).toBe(0)
        }
        expect(await payload.findByID({ collection, id: account.id, depth: 0, overrideAccess: true })).toEqual(original)
      } finally {
        await payload.delete({ collection, id: account.id, overrideAccess: true })
      }
    },
  )

  it('does not provision or authorize a password session without a matching Payload account', async () => {
    const id = randomUUID()
    const credentials = provider.registerAlias('password-' + email, id, 'platform')
    expect((await passwordLogin(credentials)).ok).toBe(true)
    expect(await active()).toBeNull()
    expect([401, 403, 404]).toContain((await readStaff(new Headers(requestHeaders))).status)
    expect((await staffFor(id)).docs).toHaveLength(0)
    expect(provider.calls).toMatchObject({ login: 0, directory: 0, updates: 0 })
    await logout()
  })

  it('keeps each mailbox alias independent across first Google sign-in and a later role change', async () => {
    const id = randomUUID()
    await firstGoogleSignIn(id)
    const address = (alias: string) => 'new-' + id + '+' + alias + '@findmydoc.eu'
    const staffId = randomUUID()
    const support = provider.registerAlias(address('admin'), staffId, 'platform')
    const patients = ['first', 'second'].map((name) => {
      const subject = randomUUID()
      return { subject, credentials: provider.registerAlias(address(name), subject, 'patient') }
    })
    await ensureBaseline(payload)
    const cities = await payload.find({ collection: 'cities', limit: 1, overrideAccess: true, depth: 0 })
    const { clinic } = await createPublicClinicFixture(payload, cities.docs[0]!.id, {
      slugPrefix: 'workspace-' + id.slice(0, 8),
    })
    const access = ['conversation-moderation'] as const
    const clinics = ['assigned', 'pending'].map((name) => ({ email: address(name), subject: randomUUID() }))
    try {
      const alias = await payload.create({
        collection: 'platformStaff',
        overrideAccess: true,
        context: { trustedPlatformStaffOps: true },
        data: { email: support.email, role: 'support', supabaseUserId: staffId, capabilities: [...access] },
      })
      const persons: Array<{ credentials: Credentials; id: number }> = []
      for (const { subject, credentials } of patients) {
        const patient = await payload.create({
          collection: 'patients',
          overrideAccess: true,
          data: { firstName: 'Alias', lastName: 'Patient', email: credentials.email, supabaseUserId: subject },
        })
        persons.push({ credentials, id: patient.id })
      }
      const accounts: Array<{ password: typeof provider; id: number; assigned: boolean }> = []
      for (const [index, account] of clinics.entries()) {
        const member = await reserveClinic(account.email, account.subject)
        if (!index) await asClinicScopedPayloadUser(payload, member, clinic.id)
        const password = await workspaceProvider(account.subject, account.email, target)
        password.auth.user.app_metadata = { user_type: 'clinic', provider: 'email', providers: ['email'] }
        password.auth.user.identities = []
        accounts.push({ password, id: member.id, assigned: !index })
      }

      async function aliases() {
        expect((await passwordLogin({ ...support, password: patients[0]!.credentials.password })).status).toBe(401)
        expect(await active()).toBeNull()
        expect((await passwordLogin(support)).status).toBe(200)
        const signedIn = await payload.auth({ headers: browserHeaders() })
        expect(signedIn.permissions.canAccessAdmin).toBe(true)
        expect(signedIn.user).toMatchObject({
          collection: 'platformStaff',
          id: alias.id,
          role: 'support',
          capabilities: access,
        })
        expect((await readStaff(browserHeaders())).status).toBe(200)
        expect((await readOperation('clinicGroups', browserHeaders())).status).toBe(200)
        expect((await readOperation('payload-mcp-api-keys', browserHeaders())).status).toBe(403)
        await logout()
        for (const person of persons) {
          expect((await passwordLogin(person.credentials)).status).toBe(200)
          expect(await active()).toMatchObject({ collection: 'patients', id: person.id })
          expect([401, 403, 404]).toContain((await readStaff(new Headers(requestHeaders))).status)
          await logout()
        }
        for (const account of accounts) {
          installProvider(account.password)
          const headers = bearer(await account.password.session(undefined, 'password'))
          if (account.assigned)
            expect(await principal(headers)).toMatchObject({ collection: 'clinicStaff', id: account.id })
          else expect(await principal(headers)).toBeNull()
          expect([401, 403, 404]).toContain((await readStaff(headers)).status)
          expect(account.password.calls.directory).toBe(0)
        }
        installProvider(provider)
        return Promise.all([
          payload.findByID({ collection: 'platformStaff', id: alias.id, depth: 0 }),
          ...persons.map(({ id }) => payload.findByID({ collection: 'patients', id, depth: 0 })),
          ...accounts.map(({ id }) => payload.findByID({ collection: 'clinicStaff', id, depth: 0 })),
        ])
      }
      const original = await aliases()
      await signIn()
      const primary = (await staffFor(id)).docs[0]!
      expect(primary.id).not.toBe(alias.id)
      expect(await active()).toMatchObject({ id: primary.id, role: 'admin', capabilities: [] })
      expect((await readOperation('payload-mcp-api-keys', browserHeaders())).status).toBe(200)
      await logout()
      expect(await aliases()).toEqual(original)
      provider.groups.set(provider.roleGroups['content-manager'], { members: [provider.direct] })
      const next = await prepare()
      provider.auth.sessions.set(next.body.credential, provider.secondSession)
      expect((await request(next.body, next.cookie)).status).toBe(200)
      expect(await active()).toMatchObject({ id: primary.id, role: 'content-manager', capabilities: [] })
      await logout()
      expect(await aliases()).toEqual(original)
      expect(provider.calls).toMatchObject({ login: 2, directory: 10, updates: 1, unexpected: 0 })
    } finally {
      await payload.delete({
        collection: 'patients',
        where: { supabaseUserId: { in: patients.map(({ subject }) => subject) } },
        overrideAccess: true,
      })
      await payload.delete({
        collection: 'clinicStaff',
        where: { supabaseUserId: { in: clinics.map(({ subject }) => subject) } },
        overrideAccess: true,
      })
      await payload.delete({
        collection: 'platformStaff',
        where: { supabaseUserId: { in: [staffId, id] } },
        overrideAccess: true,
      })
      await cleanupClinicFixture(payload, clinic.id)
    }
  }, 60000)

  it('does not replace an existing browser session when the linked staff email is an alias', async () => {
    const original = await stored()
    const primary = 'primary-' + email
    provider = installProvider(await workspaceProvider(subject, primary, target))
    browser.set('sb-offline-auth-token', 'previous-session')
    const { body, cookie } = await prepare()
    expect((await request(body, cookie)).status).toBe(403)
    expect(provider.calls).toMatchObject({ directory: 0, revocations: 1 })
    expect(Array.from(browser)).toEqual([['sb-offline-auth-token', 'previous-session']])
    expect(await stored()).toEqual(original)
  })

  it('cannot attach an unprovisioned subject to an existing staff email', async () => {
    const original = await stored()
    const unknown = randomUUID()
    provider = installProvider(await workspaceProvider(unknown, email, target))
    const { body, cookie } = await prepare()
    expect((await request(body, cookie)).ok).toBe(false)
    expect(browser.size).toBe(0)
    expect(provider.calls.directory).toBe(0)
    const matches = await payload.find({
      collection: 'platformStaff',
      overrideAccess: true,
      where: { supabaseUserId: { equals: unknown } },
    })
    expect(matches.totalDocs).toBe(0)
    expect(await stored()).toEqual(original)
  })

  it('does not renew an approval with a new access token or accept mismatched runtime settings', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    expect(await principal(headers)).toMatchObject({ id: staff.id })
    vi.stubEnv('VERCEL_ENV', target === 'preview' ? 'development' : 'preview')
    expect(await principal(headers)).toBeNull()
    expect((await request({ action: 'start' })).status).toBe(404)
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(await principal(headers)).toBeNull()
    expect((await request({ action: 'start' })).status).toBe(404)
    vi.stubEnv('VERCEL_ENV', target)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.advanceTimersByTime(30 * 60 * 1000)
    expect(await principal(bearer(await provider.session()))).toBeNull()
    expect(provider.calls.directory).toBe(5)
  })

  it('denies staff access after a lost approval reply even when Supabase cannot confirm sign-out', async () => {
    await signIn()
    const active = provider
    browser.clear()
    provider = installProvider(await workspaceProvider(subject, email, target))
    const { body, cookie } = await prepare()
    const create = payload.create.bind(payload)
    let lostApprovalReplies = 0
    vi.spyOn(payload, 'create').mockImplementation(async (input) => {
      const saved = await create(input)
      if (input.collection === 'payload-kv' && 'key' in saved && saved.key?.includes(':session:')) {
        lostApprovalReplies++
        throw new Error('Lost approval reply')
      }
      return saved
    })
    const transport = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init)
      const response = await transport(req)
      if (new URL(req.url).pathname === '/auth/v1/logout') return Response.json({ code: 'bad_jwt' }, { status: 401 })
      return response
    })

    const response = await request(body, cookie)
    expect(lostApprovalReplies).toBe(1)
    expect(response.status).toBe(503)
    expect(response.headers.has('set-cookie')).toBe(false)
    expect(browser.size).toBe(0)
    expect(provider.calls.revocations).toBe(1)
    expect([401, 403, 404]).toContain((await readStaff(bearer(provider.auth.lastToken))).status)
    installProvider(active)
    expect((await readStaff(bearer(active.auth.lastToken))).status).toBe(200)
  })

  it('revokes the exact verified session on logout, including a previously issued bearer token', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    expect(await principal(headers)).toMatchObject({ id: staff.id })
    expect(await signOutAction()).toBe(true)
    expect(await principal(headers)).toBeNull()
    expect(browser.size).toBe(0)
    expect((await readStaff(bearer(await provider.session(provider.secondSession, 'password')))).status).toBe(200)
    expect(provider.calls.directory).toBe(5)
  })

  it('accepts a signed challenge once, even with simultaneous submissions', async () => {
    const { body, cookie } = await prepare()
    const result = await Promise.all([request(body, cookie), request(body, cookie)])
    expect(result.filter((response) => response.ok)).toHaveLength(1)
    expect((await request(body, cookie)).ok).toBe(false)
    expect(provider.calls.login).toBe(1)
    expect(provider.calls.directory).toBe(5)
  })

  it('rejects a foreign origin, a missing or wrong challenge, and a mismatched domain before token exchange', async () => {
    expect((await request({ action: 'start' }, undefined, 'https://other.invalid')).status).toBe(403)
    const initial = await prepare()
    expect((await request(initial.body)).ok).toBe(false)
    const other = await prepare()
    expect((await request(initial.body, other.cookie)).ok).toBe(false)
    const foreign = await prepare({ hd: 'outside.invalid' })
    expect((await request(foreign.body, foreign.cookie)).ok).toBe(false)
    expect(provider.calls).toMatchObject({ login: 0, credentials: 0, directory: 0, unexpected: 0 })
    expect(browser.size).toBe(0)
  })

  it.each([
    'suspended',
    'archived',
    'different primary',
    'indirect',
    'missing',
    'incomparable roles',
    'incomplete',
    'unlinked',
    'wrong session',
  ] as const)('rejects %s without publishing cookies or changing the principal', async (reason) => {
    const initial = await stored()
    const { account, groups, roleGroups, direct, auth } = provider
    if (reason === 'suspended') account.suspended = true
    if (reason === 'archived') account.archived = true
    if (reason === 'different primary') account.primaryEmail = 'other-' + email
    if (reason === 'indirect') groups.set(roleGroups.admin, { members: [{ ...direct, type: 'GROUP' }] })
    if (reason === 'missing') groups.set(roleGroups.admin, { members: [] })
    if (reason === 'incomparable roles') {
      groups.set(roleGroups.support, { members: [direct] })
      groups.set(roleGroups['content-manager'], { members: [direct] })
    }
    if (reason === 'incomplete') groups.set(roleGroups.support, {})
    if (reason === 'unlinked') auth.user.identities = []
    if (reason === 'wrong session') auth.method = 'password'
    const { body, cookie } = await prepare()
    const response = await request(body, cookie)
    expect(response.ok).toBe(false)
    expect(browser.size).toBe(0)
    expect(await stored()).toEqual(initial)
    if (reason === 'unlinked' || reason === 'wrong session') expect(provider.calls.directory).toBe(0)
    if (reason !== 'wrong session') expect(await principal(bearer(provider.auth.lastToken))).toBeNull()
  })
})
