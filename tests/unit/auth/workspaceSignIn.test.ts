import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { workspaceConfiguration } from '@/auth/workspace/configuration'
import { googleIdentity } from '@/auth/workspace/identity'
import { createChallenge, extendChallenge, readChallenge } from '@/auth/workspace/nonce'
import { previewOrigin, workspaceClient, workspaceOrigin, workspaceProvider } from '../../fixtures/workspaceSignIn'

const email = 'offline@findmydoc.eu'
let provider: Awaited<ReturnType<typeof workspaceProvider>>
beforeEach(async () => {
  provider = await workspaceProvider(randomUUID(), email)
  provider.install()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Workspace sign-in availability', () => {
  const localHeaders = new Headers({ host: new URL(workspaceOrigin).host })
  it('requires the actual Development host without trusting forwarding headers', () => {
    expect(workspaceConfiguration()).toBeNull()
    expect(workspaceConfiguration(new Headers({ 'x-forwarded-host': new URL(workspaceOrigin).host }))).toBeNull()
    expect(workspaceConfiguration(new Headers({ host: 'localhost:3001' }))).toBeNull()
  })
  it('enables an explicitly configured local development client', () => {
    vi.stubEnv('NEXT_PUBLIC_DEPLOYMENT_ENV', undefined)
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', undefined)
    expect(workspaceConfiguration(localHeaders)?.clientId).toBe(workspaceClient)
  })
  it('resolves the production reader only for the production host', async () => {
    const production = await workspaceProvider(randomUUID(), email, 'production')
    production.install()
    expect(workspaceConfiguration(new Headers({ host: 'findmydoc.eu' }))).toMatchObject({
      environment: 'production',
      origin: production.origin,
      clientId: workspaceClient,
    })
    expect(workspaceConfiguration(localHeaders)).toBeNull()
  })
  it.each(['production', 'staging', undefined])(
    'rejects an environment %s without a configured server origin',
    async (target) => {
      const hosted = await workspaceProvider(randomUUID(), email, 'preview')
      hosted.install()
      for (const key of [
        'VERCEL_ENV',
        'VERCEL_TARGET_ENV',
        'DEPLOYMENT_ENVIRONMENT',
        'NEXT_PUBLIC_DEPLOYMENT_ENV',
        'NEXT_PUBLIC_VERCEL_ENV',
      ]) {
        vi.stubEnv(key, target)
      }
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', undefined)
      expect(workspaceConfiguration(localHeaders)).toBeNull()
    },
  )
  it('enables Google only on the shared Preview host without requiring a build token', async () => {
    const preview = await workspaceProvider(randomUUID(), email, 'preview')
    preview.install()
    const host = new URL(previewOrigin).host
    expect(workspaceConfiguration(new Headers({ host }))).toMatchObject({
      environment: 'preview',
      origin: previewOrigin,
      clientId: workspaceClient,
    })
    expect(workspaceConfiguration()).toBeNull()
    for (const other of ['branch.vercel.app', 'preview.findmydoc.eu.invalid', 'findmydoc.eu', host + ':8080']) {
      expect(workspaceConfiguration(new Headers({ host: other, 'x-forwarded-host': host }))).toBeNull()
    }
  })
  it.each([
    ['VERCEL', undefined],
    ['VERCEL', '0'],
    ['VERCEL_TARGET_ENV', 'production'],
    ['VERCEL_DEPLOYMENT_ID', ''],
    ['NEXT_PUBLIC_SERVER_URL', 'https://branch.vercel.app'],
    ['GOOGLE_WORKSPACE_PREVIEW_ENABLED', undefined],
    ['GOOGLE_WORKSPACE_PREVIEW_ENABLED', 'false'],
    ['GOOGLE_WORKSPACE_PREVIEW_ENABLED', '1'],
  ] as const)('rejects a Preview deployment with an invalid %s (%s)', async (key, value) => {
    const preview = await workspaceProvider(randomUUID(), email, 'preview')
    preview.install()
    vi.stubEnv(key, value)
    expect(workspaceConfiguration(new Headers({ host: new URL(previewOrigin).host }))).toBeNull()
  })
  it.each([
    ['VERCEL_ENV', 'preview'],
    ['NEXT_PUBLIC_VERCEL_ENV', 'preview'],
    ['NEXT_PUBLIC_DEPLOYMENT_ENV', 'production'],
    ['VERCEL_ENV', 'production'],
    ['VERCEL', '1'],
    ['VERCEL_DEPLOYMENT_ID', 'dpl_elsewhere'],
    ['RELEASE_VERSION', 'v1.0.0'],
    ['DEPLOYMENT_ENVIRONMENT', 'preview'],
    ['DEPLOYMENT_ENVIRONMENT', 'production'],
    ['DEPLOYMENT_ENVIRONMENT', 'unrecognized'],
    ['NEXT_PUBLIC_SERVER_URL', 'https://outside.invalid'],
    ['GOOGLE_WORKSPACE_CLIENT_ID', 'invalid'],
    ['GOOGLE_WORKSPACE_SUPPORT_GROUP', 'outside@invalid.test'],
    ['GOOGLE_WORKSPACE_SUPPORT_GROUP', 'offline-admin@findmydoc.eu'],
    ['GOOGLE_WORKSPACE_ADMIN_GROUP', ''],
    ['GOOGLE_WORKSPACE_CONTENT_MANAGER_GROUP', ''],
    ['GOOGLE_WORKSPACE_SERVICE_ACCOUNT', ''],
    ['GOOGLE_WORKLOAD_IDENTITY_AUDIENCE', ''],
    ['VERCEL_OIDC_TOKEN', ''],
    ['NEXT_PUBLIC_SUPABASE_ANON_KEY', ''],
    ['NEXT_PUBLIC_SUPABASE_URL', 'https://outside.invalid'],
  ])('stays disabled with incomplete or conflicting %s', (key, value) => {
    vi.stubEnv(key, value)
    expect(workspaceConfiguration(localHeaders)).toBeNull()
  })
})

describe('Google Identity Services sign-in proof', () => {
  const secret = randomUUID()
  it('binds a fresh random challenge to the signing key, client and a five-minute window', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const first = createChallenge(secret, workspaceClient)
    const second = createChallenge(secret, workspaceClient)
    expect(first.nonce).not.toEqual(second.nonce)
    expect(readChallenge(first.cookie, secret, workspaceClient)).toMatchObject({
      nonce: first.nonce,
      expiresAt: Date.now() + 300000,
    })
    expect(readChallenge(first.cookie, randomUUID(), workspaceClient)).toBeNull()
    expect(readChallenge(first.cookie, secret, 'other')).toBeNull()
    expect(readChallenge(first.cookie + '0', secret, workspaceClient)).toBeNull()
    vi.setSystemTime(Date.now() - 1)
    expect(readChallenge(first.cookie, secret, workspaceClient)).toBeNull()
    vi.advanceTimersByTime(300000)
    expect(readChallenge(first.cookie, secret, workspaceClient)?.nonce).toBe(first.nonce)
    vi.advanceTimersByTime(1)
    expect(readChallenge(first.cookie, secret, workspaceClient)).toBeNull()
  })
  it('signs the absolute deadline and permits a final full window ending exactly at that deadline', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.now()
    const first = createChallenge(secret, workspaceClient)
    const tampered = first.cookie.replace(String(start + 3300000), String(start + 3600000))
    expect(tampered).not.toEqual(first.cookie)
    expect(readChallenge(tampered, secret, workspaceClient)).toBeNull()
    let cookie = first.cookie
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(270000)
      const extended = extendChallenge(cookie, secret, workspaceClient, first.nonce)
      expect(extended?.canExtend).toBe(true)
      cookie = extended!.cookie
    }
    vi.advanceTimersByTime(150000)
    const last = extendChallenge(cookie, secret, workspaceClient, first.nonce)!
    expect(last.canExtend).toBe(false)
    vi.advanceTimersByTime(150000)
    const final = extendChallenge(last.cookie, secret, workspaceClient, first.nonce)!
    expect(readChallenge(final.cookie, secret, workspaceClient)).toMatchObject({
      nonce: first.nonce,
      expiresAt: start + 3300000,
      retainUntil: start + 3300000,
    })
    vi.advanceTimersByTime(1)
    expect(extendChallenge(final.cookie, secret, workspaceClient, first.nonce)).toBeNull()
  })

  it('verifies a signed, primary-domain identity with the exact challenge and audience', async () => {
    const { nonce } = createChallenge(secret, workspaceClient)
    const signed = await provider.google(nonce)
    expect(await googleIdentity(signed, workspaceClient, nonce)).toEqual({ id: provider.googleId, email })
    const party = await provider.google(nonce, { azp: workspaceClient, iss: 'accounts.google.com' })
    expect(await googleIdentity(party, workspaceClient, nonce)).toEqual({ id: provider.googleId, email })
    expect(await googleIdentity(signed, 'wrong-client', nonce)).toBeNull()
    expect(await googleIdentity(signed, workspaceClient, 'other')).toBeNull()
    const parts = signed.split('.')
    const signature = parts[2]!
    parts[2] = (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1)
    expect(await googleIdentity(parts.join('.'), workspaceClient, nonce)).toBeNull()
  })
  it.each([
    { hd: 'other.invalid' },
    { hd: undefined },
    { email_verified: false },
    { email_verified: 'true' },
    { sub: '' },
    { email: 'offline@external.invalid' },
    { email: 'offline@sub.findmydoc.eu' },
    { azp: 'other-client' },
    { iss: 'https://outside.invalid' },
    { aud: [workspaceClient, 'another-client'] },
    { exp: undefined },
    { exp: 1 },
    { iat: 1 },
    { iat: undefined },
    { iat: Math.floor(Date.now() / 1000) + 3600 },
  ])('rejects signed claims outside the Workspace policy, case %#', async (claims) => {
    const { nonce } = createChallenge(secret, workspaceClient)
    const signed = await provider.google(nonce, claims)
    expect(await googleIdentity(signed, workspaceClient, nonce)).toBeNull()
  })
})
