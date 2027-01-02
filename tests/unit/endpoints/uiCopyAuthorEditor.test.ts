import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { uiCopyAuthorEditorEndpoints } from '@/endpoints/uiCopyAuthorEditor'
import { syntheticSessionClaims } from '../../fixtures/supabaseSession'

const websiteOrigin = 'https://findmydoc-portal-abcde1234-findmydoc.vercel.app'
const crossOriginEditor = 'https://editor.findmydoc.eu'
const originAlias = 'https://preview.findmydoc.eu'
const draftPath = '/ui-copy/editor/drafts'
const editorOrigin = 'https://findmydoc-ui-copy-editor-edcba4321-findmydoc.vercel.app'
const authorSubject = 'test-subject'
const authorSessionId = 'c570b087-0ea4-4f82-a6e7-dbb828df0b53'

vi.mock('@/auth/utilities/supaBaseServer', () => ({
  createClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test-auth-token' } } }),
      getClaims: async (token: string) =>
        syntheticSessionClaims(authorSubject, token === 'google' ? 'oauth' : 'password', authorSessionId),
    },
  }),
}))

beforeEach(() => {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('VERCEL_URL', new URL(websiteOrigin).hostname)
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', undefined)
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', editorOrigin)
  vi.stubEnv('UI_COPY_EDITOR_ORIGIN', crossOriginEditor)
})

afterEach(() => vi.unstubAllEnvs())

function draftRequest({
  destination = websiteOrigin,
  headers = {},
  method = 'get',
  role = 'content-manager',
}: {
  destination?: string
  headers?: HeadersInit
  method?: 'get' | 'post' | 'options'
  role?: 'content-manager' | 'support' | null
} = {}) {
  const endpoint = uiCopyAuthorEditorEndpoints.find(
    (endpoint) => endpoint.method === method && endpoint.path === draftPath,
  )
  const request = new Request(destination + '/api' + draftPath, { headers, method: method.toUpperCase() })
  return endpoint!.handler(
    Object.assign(request, {
      origin: new URL(request.url).origin,
      user: role && { id: 1, collection: 'platformStaff', supabaseUserId: authorSubject },
      payload: {
        findByID: async () => ({ role }),
        find: async () => ({ docs: [] }),
      },
    }) as unknown as PayloadRequest,
  )
}

it.each(['Bearer google', 'Bearer invalid extra'])(
  'does not substitute the cookie session for an unauthorized draft request (%s)',
  async (authorization) => {
    const response = await draftRequest({ headers: { 'Sec-Fetch-Site': 'same-origin', authorization } })
    expect(response.status).toBe(401)
  },
)

it('allows a same-origin Website browser to list its drafts without an Origin header', async () => {
  const response = await draftRequest({ headers: { 'Sec-Fetch-Site': 'same-origin' } })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ drafts: [] })
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(response.headers.get('access-control-allow-origin')).toBeNull()
})

it.each<{ destination?: string; headers: HeadersInit }>([
  { headers: { 'Sec-Fetch-Site': 'same-site' } },
  { headers: { 'Sec-Fetch-Site': 'cross-site' } },
  { headers: { origin: websiteOrigin } },
  { headers: { 'Sec-Fetch-Site': 'same-origin', origin: crossOriginEditor } },
  { destination: originAlias, headers: { 'Sec-Fetch-Site': 'same-origin', origin: websiteOrigin } },
])('denies a GET without a trusted Website browser context: %j', async (request) => {
  const response = await draftRequest(request)
  expect(response.status).toBe(403)
  expect(response.headers.get('access-control-allow-origin')).toBeNull()
})

it.each<{ destination?: string; headers: HeadersInit }>([
  { headers: { 'Sec-Fetch-Site': 'same-origin' } },
  { headers: { origin: crossOriginEditor } },
  { destination: originAlias, headers: { origin: websiteOrigin } },
])('denies a POST without the exact Website request destination and Origin: %j', async (request) => {
  const response = await draftRequest({ ...request, method: 'post', role: null })
  expect(response.status).toBe(403)
})

it('checks staff authentication for both same-origin reads and writes', async () => {
  const anonymousRead = await draftRequest({ headers: { 'Sec-Fetch-Site': 'same-origin' }, role: null })
  expect(anonymousRead.status).toBe(401)
  const anonymousWrite = await draftRequest({ method: 'post', headers: { origin: websiteOrigin }, role: null })
  expect(anonymousWrite.status).toBe(401)
  const unsupportedRole = await draftRequest({ headers: { 'Sec-Fetch-Site': 'same-origin' }, role: 'support' })
  expect(unsupportedRole.status).toBe(403)
})

it('rejects cross-origin preflight in the generated deployment mode', async () => {
  const response = await draftRequest({ method: 'options', headers: { origin: crossOriginEditor } })
  expect(response.status).toBe(403)
  expect(response.headers.get('access-control-allow-origin')).toBeNull()
})

it('preserves the configured cross-origin mode and its credentialed CORS when the opt-in is absent', async () => {
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', undefined)
  const request = { destination: originAlias, headers: { origin: crossOriginEditor } }
  const response = await draftRequest(request)
  expect(response.status).toBe(200)
  expect(response.headers.get('access-control-allow-origin')).toBe(crossOriginEditor)
  expect(response.headers.get('access-control-allow-credentials')).toBe('true')

  const preflight = await draftRequest({ ...request, method: 'options' })
  expect(preflight.status).toBe(204)
  expect(preflight.headers.get('access-control-allow-origin')).toBe(crossOriginEditor)
  expect(preflight.headers.get('access-control-allow-methods')).toBe('GET, POST')
  expect((await draftRequest({ destination: originAlias, headers: { 'Sec-Fetch-Site': 'same-origin' } })).status).toBe(
    403,
  )
})
