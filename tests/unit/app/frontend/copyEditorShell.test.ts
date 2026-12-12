import { NextRequest } from 'next/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { GET, HEAD, OPTIONS } from '@/app/copy-editor/[[...asset]]/route'

const websiteOrigin = 'https://findmydoc-portal-abcde1234-findmydoc.vercel.app'
const editorOrigin = 'https://findmydoc-ui-copy-editor-edcba4321-findmydoc.vercel.app'
const invocation = 'test-invocation-identity'

beforeEach(() => {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('VERCEL_URL', new URL(websiteOrigin).hostname)
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', undefined)
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', editorOrigin)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('serves the editor under the Website origin without sharing browser credentials', async () => {
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_TOKEN', 'test-website-service-bearer-fixture')
  const fetchEditor = vi.fn(
    async (_url: URL, _options: RequestInit) =>
      new Response('<!doctype html><title>Test editor</title>', {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': 'default-src *',
          'set-cookie': 'external=1',
          'x-editor-private': 'test-upstream-header',
        },
      }),
  )
  vi.stubGlobal('fetch', fetchEditor)

  const result = await GET(
    new NextRequest(`${websiteOrigin}/copy-editor/index.html`, {
      headers: {
        authorization: 'Bearer test-browser-identity',
        cookie: 'staff=session',
        'x-vercel-oidc-token': invocation,
        'x-vercel-trusted-oidc-idp-token': 'test-incoming-credential',
      },
    }),
  )

  expect(result.status).toBe(200)
  expect(await result.text()).toContain('<title>Test editor</title>')
  expect(fetchEditor).toHaveBeenCalledOnce()
  expect(fetchEditor.mock.calls[0]?.[0].href).toBe(`${editorOrigin}/`)
  const options = fetchEditor.mock.calls[0]?.[1]
  expect(options).toMatchObject({ method: 'GET', cache: 'no-store', redirect: 'error' })
  expect(Object.fromEntries(new Headers(options?.headers))).toEqual({ 'x-vercel-trusted-oidc-idp-token': invocation })
  expect(result.headers.get('content-type')).toBe('text/html; charset=utf-8')
  expect(result.headers.get('cache-control')).toBe('private, no-store')
  expect(result.headers.get('content-security-policy')).toContain("frame-src 'self'")
  expect(result.headers.get('content-security-policy')).toContain("connect-src 'self'")
  expect(result.headers.get('referrer-policy')).toBe('no-referrer')
  expect(result.headers.get('x-robots-tag')).toContain('noindex')
  expect(result.headers.get('x-content-type-options')).toBe('nosniff')
  expect(result.headers.get('set-cookie')).toBeNull()
  expect(result.headers.get('x-editor-private')).toBeNull()
})

it('provides local browser config and redirects the shell root without calling the editor deployment', async () => {
  const fetchEditor = vi.fn()
  vi.stubGlobal('fetch', fetchEditor)

  const root = await GET(new NextRequest(`${websiteOrigin}/copy-editor`))
  expect(root.status).toBe(307)
  expect(root.headers.get('location')).toBe('/copy-editor/index.html')
  const config = await GET(new NextRequest(`${websiteOrigin}/copy-editor/editor-config`))
  expect(config.status).toBe(200)
  expect(await config.json()).toEqual({ websiteOrigin })
  expect(fetchEditor).not.toHaveBeenCalled()
})

it.each([
  ['editor.css', 'text/css'],
  ['editor.mjs', 'text/javascript'],
  ['copy-browser.mjs', 'text/javascript'],
  ['preview-location.mjs', 'text/javascript'],
  ['autosave.mjs', 'text/javascript'],
])('serves the pinned %s resource with its expected MIME type', async (asset, type) => {
  const fetchEditor = vi.fn(async (_url: URL) => new Response('test asset', { headers: { 'content-type': type } }))
  vi.stubGlobal('fetch', fetchEditor)
  const response = await GET(
    new NextRequest(`${websiteOrigin}/copy-editor/${asset}`, { headers: { 'x-vercel-oidc-token': invocation } }),
  )
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe(type + '; charset=utf-8')
  expect(fetchEditor.mock.calls[0]?.[0].href).toBe(editorOrigin + '/' + asset)
})

it.each(['/copy-editor/internal/prepare', '/copy-editor/github-token', '/copy-editor/editor.mjs?credential=test'])(
  'keeps %s outside the editor asset allowlist',
  async (path) => {
    const fetchEditor = vi.fn()
    vi.stubGlobal('fetch', fetchEditor)
    const response = await GET(
      new NextRequest(websiteOrigin + path, { headers: { 'x-vercel-oidc-token': invocation } }),
    )
    expect(response.status).toBe(404)
    expect(fetchEditor).not.toHaveBeenCalled()
  },
)

it.each([
  ['HEAD', HEAD],
  ['OPTIONS', OPTIONS],
])('denies %s to the editor shell', async (method, handle) => {
  const fetchEditor = vi.fn()
  vi.stubGlobal('fetch', fetchEditor)
  const response = await handle(new NextRequest(`${websiteOrigin}/copy-editor/index.html`, { method }))
  expect(response.status).toBe(405)
  expect(response.headers.get('allow')).toBe('GET')
  expect(fetchEditor).not.toHaveBeenCalled()
})

it('rejects a Website alias even when forwarding headers and Origin name the deployment URL', async () => {
  const fetchEditor = vi.fn()
  vi.stubGlobal('fetch', fetchEditor)
  const websiteHost = new URL(websiteOrigin).hostname
  const response = await GET(
    new NextRequest('https://other-alias.vercel.app/copy-editor/index.html', {
      headers: {
        host: websiteHost,
        'x-forwarded-host': websiteHost,
        origin: websiteOrigin,
        'x-vercel-oidc-token': invocation,
      },
    }),
  )
  expect(response.status).toBe(404)
  expect(fetchEditor).not.toHaveBeenCalled()
})

it.each([
  ['VERCEL_ENV', 'production'],
  ['DEPLOYMENT_ENVIRONMENT', 'production'],
  ['UI_COPY_RUNTIME_PREVIEW', 'false'],
  ['UI_COPY_EDITOR_SERVICE_ORIGIN', 'https://other-project-edcba4321-findmydoc.vercel.app'],
  ['UI_COPY_EDITOR_SERVICE_ORIGIN', 'https://findmydoc-ui-copy-editor-git-branch-findmydoc.vercel.app'],
  ['UI_COPY_EDITOR_SERVICE_ORIGIN', editorOrigin + ':443'],
  ['VERCEL_URL', new URL(websiteOrigin).hostname + ':443'],
])('fails closed with %s set to %s', async (name, value) => {
  vi.stubEnv(name, value)
  const fetchEditor = vi.fn()
  vi.stubGlobal('fetch', fetchEditor)
  const response = await GET(
    new NextRequest(`${websiteOrigin}/copy-editor/index.html`, { headers: { 'x-vercel-oidc-token': invocation } }),
  )
  expect(response.status).toBe(404)
  expect(fetchEditor).not.toHaveBeenCalled()
})

it('requires a Website invocation identity to fetch the static shell', async () => {
  const fetchEditor = vi.fn()
  vi.stubGlobal('fetch', fetchEditor)
  const response = await GET(
    new NextRequest(`${websiteOrigin}/copy-editor/index.html`, {
      headers: { 'x-vercel-trusted-oidc-idp-token': 'test-incoming-credential' },
    }),
  )
  expect(response.status).toBe(503)
  expect(fetchEditor).not.toHaveBeenCalled()
})

it.each([
  () => Response.redirect('https://other-project-edcba4321-findmydoc.vercel.app/'),
  () => new Response('test content', { headers: { 'content-type': 'text/javascript' } }),
  () => new Response('x'.repeat(256 * 1024 + 1), { headers: { 'content-type': 'text/html' } }),
])('fails closed when the upstream response is unsafe for the HTML route', async (upstream) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => upstream()),
  )
  const response = await GET(
    new NextRequest(`${websiteOrigin}/copy-editor/index.html`, { headers: { 'x-vercel-oidc-token': invocation } }),
  )
  expect(response.status).toBe(502)
  expect(response.headers.get('location')).toBeNull()
  expect(await response.text()).toBe('')
})
