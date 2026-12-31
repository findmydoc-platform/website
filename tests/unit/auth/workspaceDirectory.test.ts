import { randomUUID } from 'node:crypto'
import { SignJWT } from 'jose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { workspaceConfiguration } from '@/auth/workspace/configuration'
import { directoryCredentials } from '@/auth/workspace/credentials'
import { readWorkspaceRoles } from '@/auth/workspace/directory'
import { workspaceOrigin, workspaceProvider } from '../../fixtures/workspaceSignIn'
import { mockAbortTimeout } from '../helpers/abortTimeout'

describe('Workspace Directory evidence', () => {
  let provider: Awaited<ReturnType<typeof workspaceProvider>>
  const email = 'offline@findmydoc.eu'
  const localHeaders = new Headers({ host: new URL(workspaceOrigin).host })
  const check = (signal = new AbortController().signal) =>
    readWorkspaceRoles(workspaceConfiguration(localHeaders)!, { id: provider.googleId, email }, signal)
  beforeEach(async () => {
    provider = await workspaceProvider(randomUUID(), email)
    provider.install()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  it('uses the staff-independent reader and starts all four reads together before confirming two omitted lists', async () => {
    provider.groups.set(provider.roleGroups['content-manager'], { kind: 'admin#directory#members', etag: 'another' })
    const network = globalThis.fetch
    const requests: URL[] = []
    let resolve!: () => void
    const promise = new Promise<void>((complete) => {
      resolve = complete
    })
    let completed = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init)
      const url = new URL(req.url)
      if (url.hostname === 'iamcredentials.googleapis.com') {
        const data = await req.json()
        expect(data.scope.sort()).toEqual([
          'https://www.googleapis.com/auth/admin.directory.group.member.readonly',
          'https://www.googleapis.com/auth/admin.directory.user.readonly',
        ])
        expect(data.lifetime).toBe('600s')
      }
      if (url.hostname === 'admin.googleapis.com') {
        if (url.pathname.includes('/hasMember/')) expect(completed).toBe(4)
        else {
          if (url.pathname.endsWith('/members')) {
            expect(url.searchParams.get('maxResults')).toBe('200')
            expect(url.searchParams.get('includeDerivedMembership')).toBe('false')
            expect(url.searchParams.get('fields')).toBe('kind,etag,members(id,type,status),nextPageToken')
          }
          requests.push(url)
          await promise
          completed++
        }
      }
      return network(input, init)
    })
    const pending = check()
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(4))
    } finally {
      resolve()
    }
    expect(await pending).toEqual(['admin'])
    expect(provider.calls).toMatchObject({ credentials: 2, directory: 6, unexpected: 0 })
  })
  it('never sends an expired, malformed or non-development workload identity to Google', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1800000000000)
    const key = crypto.getRandomValues(new Uint8Array(32))
    for (const claims of [
      { environment: 'preview', exp: 1800000001 },
      { environment: 'production', exp: 1800000001 },
      { environment: 'development', exp: 1800000000 },
      { environment: 'development', exp: 1799999999 },
      { environment: 'development' },
    ]) {
      vi.stubEnv('VERCEL_OIDC_TOKEN', await new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).sign(key))
      await expect(
        directoryCredentials(workspaceConfiguration(localHeaders)!, new AbortController().signal),
      ).rejects.toThrow('Workload identity unavailable')
    }
    vi.stubEnv('VERCEL_OIDC_TOKEN', 'malformed')
    expect(await check()).toBeNull()
    expect(provider.calls).toMatchObject({ credentials: 0, directory: 0, unexpected: 0 })
  })

  it('uses only the Preview request identity for the running deployment', async () => {
    const preview = await workspaceProvider(randomUUID(), email, 'preview')
    preview.install()
    const headers = new Headers({ host: new URL(preview.origin).host })
    const config = workspaceConfiguration(headers)!
    const signal = new AbortController().signal
    vi.stubEnv('VERCEL_OIDC_TOKEN', preview.oidc)
    await expect(directoryCredentials(config, signal, null)).rejects.toThrow('Workload identity unavailable')
    await expect(directoryCredentials(config, signal)).rejects.toThrow('Workload identity unavailable')
    const key = crypto.getRandomValues(new Uint8Array(32))
    const deployment = process.env.VERCEL_DEPLOYMENT_ID
    for (const claims of [
      { environment: 'preview', deployment_id: 'dpl_elsewhere' },
      { environment: 'preview' },
      { environment: 'development', deployment_id: deployment },
      { environment: 'production', deployment_id: deployment },
    ]) {
      const invalid = await new SignJWT(claims).setExpirationTime('1m').setProtectedHeader({ alg: 'HS256' }).sign(key)
      await expect(directoryCredentials(config, signal, invalid)).rejects.toThrow('Workload identity unavailable')
    }
    expect(preview.calls.credentials).toBe(0)
    vi.stubEnv('VERCEL_OIDC_TOKEN', provider.oidc)
    await expect(directoryCredentials(config, signal, preview.oidc)).resolves.toBe('reader')
    expect(preview.calls.credentials).toBe(2)
  })

  it('reports the complete direct role set only after confirming every omitted list', async () => {
    provider.groups.set(provider.roleGroups['content-manager'], { members: [provider.direct] })
    expect(await check()).toEqual(['admin', 'content-manager'])
    expect(provider.calls.directory).toBe(5)
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    expect(await check()).toEqual(['content-manager'])
    expect(provider.calls.directory).toBe(10)
    provider.groups.set(provider.roleGroups['content-manager'], { members: [] })
    expect(await check()).toEqual([])
    expect(provider.calls.directory).toBe(15)
  })

  it('distinguishes confirmed absence from an incomplete result even without any reported direct role', async () => {
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new Request(input, init).url.includes('/hasMember/')) return Response.json({ isMember: true })
      return network(input, init)
    })
    expect(await check()).toBeNull()
  })

  it('discards a complete response if the request was canceled at the final membership check', async () => {
    const controller = new AbortController()
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(input, init)
      if (request.url.includes('/hasMember/')) controller.abort()
      return response
    })
    expect(await check(controller.signal)).toBeNull()
  })

  it('accepts a user found on a later page only after completing all groups', async () => {
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url)
      if (decodeURIComponent(url.pathname).includes(provider.roleGroups.admin) && !url.searchParams.has('pageToken')) {
        provider.calls.directory++
        return Response.json({ members: [{ type: 'GROUP', id: 'nested' }], nextPageToken: 'next-page' })
      }
      return network(input, init)
    })
    expect(await check()).toEqual(['admin'])
    expect(provider.calls.directory).toBe(6)
  })
  it.each([
    {},
    { kind: 'admin#directory#members' },
    { members: 'invalid' },
    { members: [{ type: 'USER', id: 'a' }] },
    { members: [], nextPageToken: '' },
    { members: [], nextPageToken: 'repeated' },
    { members: [{ type: 'UNKNOWN', id: 'x' }] },
  ])('fails closed on malformed data or looping pages, case %#', async (page) => {
    provider.groups.set(provider.roleGroups.support, page)
    expect(await check()).toBeNull()
    expect(provider.calls.directory).toBeLessThanOrEqual(5)
  })
  it.each([true, null, 'false'])('never treats an indirect lookup with %s as proof of absence', async (isMember) => {
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new Request(input, init).url.includes('/hasMember/')) return Response.json({ isMember })
      return network(input, init)
    })
    expect(await check()).toBeNull()
  })
  it('requires explicit non-membership for both omitted lists even if one confirms absence', async () => {
    provider.groups.set(provider.roleGroups['content-manager'], { kind: 'admin#directory#members', etag: 'second' })
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = decodeURIComponent(new Request(input, init).url)
      if (path.includes('/hasMember/') && path.includes(provider.roleGroups.support))
        return Response.json({ isMember: true })
      return network(input, init)
    })
    expect(await check()).toBeNull()
  })

  it('denies a second direct role even if the second membership is inactive', async () => {
    provider.groups.set(provider.roleGroups.support, { members: [{ ...provider.direct, status: 'SUSPENDED' }] })
    expect(await check()).toBeNull()
  })

  it('rejects duplicate users, inactive direct members and different Google accounts', async () => {
    provider.groups.set(provider.roleGroups.admin, { members: [provider.direct, provider.direct] })
    expect(await check()).toBeNull()
    provider.groups.set(provider.roleGroups.admin, { members: [{ ...provider.direct, status: 'SUSPENDED' }] })
    expect(await check()).toBeNull()
    provider.groups.set(provider.roleGroups.admin, { members: [provider.direct] })
    provider.account.id = 'unrelated'
    expect(await check()).toBeNull()
  })
  it('cancels a stalled second page ten seconds after starting the entire Directory check', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    mockAbortTimeout()
    const network = globalThis.fetch
    const pages: string[] = []
    const canceled = vi.fn()
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url)
      if (!decodeURIComponent(url.pathname).includes(provider.roleGroups.admin)) return network(input, init)
      const signal = init?.signal
      if (!signal) throw new Error('Missing cancellation')
      const page = url.searchParams.get('pageToken')
      pages.push(page ?? 'first')
      if (!page) {
        await new Promise((resolve) => setTimeout(resolve, 9000))
        return Response.json({ members: [provider.direct], nextPageToken: 'last' })
      }
      return new Promise<Response>((_, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            canceled()
            reject(signal.reason)
          },
          { once: true },
        )
      })
    })
    const result = vi.fn()
    void check().then(result)
    await vi.advanceTimersByTimeAsync(9999)
    expect(pages).toEqual(['first', 'last'])
    expect(canceled).not.toHaveBeenCalled()
    expect(result).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(canceled).toHaveBeenCalledOnce()
    expect(result).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('rejects a Directory check when the calling request is canceled', async () => {
    const controller = new AbortController()
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new Request(input, init).url.includes('/users/')) {
        const signal = init?.signal
        if (!signal) throw new Error('Missing cancellation')
        return new Promise<Response>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          controller.abort()
        })
      }
      return network(input, init)
    })
    expect(await check(controller.signal)).toBeNull()
  })
  it('does not trust a partial response or an unavailable federation endpoint', async () => {
    const network = globalThis.fetch
    for (const status of [206, 401, 403, 429, 503]) {
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init)
        if (req.url.includes('/users/')) return Response.json(provider.account, { status })
        return network(input, init)
      })
      expect(await check()).toBeNull()
    }
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))
    expect(await check()).toBeNull()
  })
})
