import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { copyEditorService } from '@/features/uiCopy/editorService'

const editorOrigin = 'https://findmydoc-ui-copy-editor-edcba4321-findmydoc.vercel.app'
const websiteHost = 'findmydoc-portal-abcde1234-findmydoc.vercel.app'
const bearer = 'website-editor-service-credential-fixture'
const invocation = 'test-invocation-identity'

beforeEach(() => {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('VERCEL_URL', websiteHost)
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', undefined)
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', editorOrigin)
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_TOKEN', bearer)
  vi.stubEnv('UI_COPY_EDITOR_ORIGIN', 'https://editor.findmydoc.eu')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('sends internal requests to the pinned editor with only server credentials', async () => {
  const fetchEditor = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({}))
  vi.stubGlobal('fetch', fetchEditor)
  const service = copyEditorService(
    new Headers({
      authorization: 'Bearer test-browser-identity',
      cookie: 'staff=session',
      'x-vercel-oidc-token': invocation,
      'x-vercel-trusted-oidc-idp-token': 'test-incoming-credential',
    }),
  )

  const result = await service?.post('catalog', { commit: 'a'.repeat(40) })

  expect(result?.status).toBe(200)
  expect(fetchEditor).toHaveBeenCalledOnce()
  expect(fetchEditor.mock.calls[0]?.[0].href).toBe(editorOrigin + '/internal/catalog')
  const options = fetchEditor.mock.calls[0]?.[1]
  expect(options).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error' })
  expect(Object.fromEntries(new Headers(options?.headers))).toEqual({
    authorization: 'Bearer ' + bearer,
    'content-type': 'application/json',
    'x-vercel-trusted-oidc-idp-token': invocation,
  })
})

it.each(['development', 'preview'])(
  'keeps invocation credentials off the local editor transport in %s',
  async (target) => {
    const localEditor = 'http://localhost:3000'
    vi.stubEnv('VERCEL', undefined)
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', undefined)
    vi.stubEnv('VERCEL_URL', undefined)
    vi.stubEnv('VERCEL_ENV', target)
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', target)
    vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', undefined)
    vi.stubEnv('UI_COPY_EDITOR_ORIGIN', localEditor)
    const fetchEditor = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({}))
    vi.stubGlobal('fetch', fetchEditor)
    const service = copyEditorService(
      new Headers({
        'x-vercel-oidc-token': invocation,
        'x-vercel-trusted-oidc-idp-token': 'test-incoming-credential',
        'x-vercel-protection-bypass': 'test-browser-bypass',
      }),
    )

    const result = await service?.post('catalog', { commit: 'a'.repeat(40) })

    expect(result?.status).toBe(200)
    expect(fetchEditor).toHaveBeenCalledOnce()
    expect(fetchEditor.mock.calls[0]?.[0].href).toBe(localEditor + '/internal/catalog')
    const options = fetchEditor.mock.calls[0]?.[1]
    expect(options).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error' })
    expect(Object.fromEntries(new Headers(options?.headers))).toEqual({
      authorization: 'Bearer ' + bearer,
      'content-type': 'application/json',
    })
  },
)

it('fails closed without invocation identity or a valid pinned origin', () => {
  expect(copyEditorService(new Headers({ 'x-vercel-trusted-oidc-idp-token': invocation }))).toBeNull()
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', 'https://unexpected-vercel-project.vercel.app')
  expect(copyEditorService(new Headers({ 'x-vercel-oidc-token': invocation }))).toBeNull()
})
