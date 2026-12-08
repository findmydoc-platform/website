import { createServer } from 'node:http'
import { once } from 'node:events'
import { headers } from 'next/headers'
import { afterEach, expect, it, vi } from 'vitest'

import getRequestConfig from '@/i18n/request'

vi.mock('@findmydoc-platform/ui-copy/de.json', () => ({
  default: { auth: { passwordRecovery: { request: { submit: 'Package fixture' } } } },
}))
vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('next-intl/server', () => ({ getRequestConfig: (configure: typeof getRequestConfig) => configure }))

afterEach(() => vi.unstubAllEnvs())

it('uses the active prepared German catalog for the reset request', async () => {
  const commit = 'a'.repeat(40)
  const storage = createServer((request, response) => {
    response.setHeader('content-type', 'application/json')
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    if (path === '/private-copy/active.json') {
      response.end(JSON.stringify({ commit }))
    } else if (path === `/private-copy/catalogs/${commit}/de.json`) {
      response.end(JSON.stringify({ auth: { passwordRecovery: { request: { submit: 'Aktiver Testtext' } } } }))
    } else {
      response.statusCode = 404
      response.end()
    }
  })
  storage.listen(0, '127.0.0.1')
  await once(storage, 'listening')
  const address = storage.address()
  if (!address || typeof address === 'string') throw new Error('Test storage did not bind')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_S3_BUCKET', 'private-copy')
  vi.stubEnv('UI_COPY_S3_REGION', 'test-region')
  vi.stubEnv('UI_COPY_S3_ENDPOINT', `http://127.0.0.1:${address.port}`)
  vi.stubEnv('UI_COPY_S3_ACCESS_KEY_ID', 'fixture-access')
  vi.stubEnv('UI_COPY_S3_SECRET_ACCESS_KEY', 'fixture-secret')
  vi.mocked(headers).mockResolvedValue(
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/auth/password/reset' }),
  )

  try {
    const config = await getRequestConfig({ requestLocale: Promise.resolve(undefined) })
    expect(config.messages).toMatchObject({ auth: { passwordRecovery: { request: { submit: 'Aktiver Testtext' } } } })
  } finally {
    storage.close()
    await once(storage, 'close')
  }
})

it('rejects an active catalog without the German reset button message', async () => {
  const commit = 'b'.repeat(40)
  const storage = createServer((request, response) => {
    response.setHeader('content-type', 'application/json')
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    response.end(JSON.stringify(path.endsWith('/active.json') ? { commit } : { auth: {} }))
  })
  storage.listen(0, '127.0.0.1')
  await once(storage, 'listening')
  const address = storage.address()
  if (!address || typeof address === 'string') throw new Error('Test storage did not bind')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_S3_BUCKET', 'private-copy')
  vi.stubEnv('UI_COPY_S3_REGION', 'test-region')
  vi.stubEnv('UI_COPY_S3_ENDPOINT', `http://127.0.0.1:${address.port}`)
  vi.stubEnv('UI_COPY_S3_ACCESS_KEY_ID', 'fixture-access')
  vi.stubEnv('UI_COPY_S3_SECRET_ACCESS_KEY', 'fixture-secret')
  vi.mocked(headers).mockResolvedValue(
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/auth/password/reset' }),
  )

  try {
    await expect(getRequestConfig({ requestLocale: Promise.resolve(undefined) })).rejects.toThrow(
      'Invalid prepared Product UI Copy catalog',
    )
  } finally {
    storage.close()
    await once(storage, 'close')
  }
})

it('keeps explicit locale lookups available without request headers when runtime delivery is disabled', async () => {
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'false')
  vi.mocked(headers).mockRejectedValue(new Error('No request context'))
  const config = await getRequestConfig({ locale: 'de', requestLocale: Promise.resolve(undefined) })
  expect(config.locale).toBe('de')
})

it('keeps production on packaged wording even when the preview flag is set', async () => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.mocked(headers).mockResolvedValue(
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/auth/password/reset' }),
  )
  const config = await getRequestConfig({ requestLocale: Promise.resolve(undefined) })
  expect(config.messages).toMatchObject({
    auth: { passwordRecovery: { request: { submit: 'Package fixture' } } },
  })
})

it('keeps non-pilot routes on the packaged catalog', async () => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.mocked(headers).mockResolvedValue(
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/login/patient' }),
  )
  const config = await getRequestConfig({ requestLocale: Promise.resolve(undefined) })
  expect(config.messages).toMatchObject({
    auth: { passwordRecovery: { request: { submit: 'Package fixture' } } },
  })
})

it('selects a newly active commit on the next request', async () => {
  let commit = 'a'.repeat(40)
  const storage = createServer((request, response) => {
    response.setHeader('content-type', 'application/json')
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    if (path.endsWith('/active.json')) {
      response.end(JSON.stringify({ commit }))
    } else {
      const submit = path.includes(`/${'a'.repeat(40)}/`) ? 'Erste Fassung' : 'Zweite Fassung'
      response.end(JSON.stringify({ auth: { passwordRecovery: { request: { submit } } } }))
    }
  })
  storage.listen(0, '127.0.0.1')
  await once(storage, 'listening')
  const address = storage.address()
  if (!address || typeof address === 'string') throw new Error('Test storage did not bind')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_S3_BUCKET', 'private-copy')
  vi.stubEnv('UI_COPY_S3_REGION', 'test-region')
  vi.stubEnv('UI_COPY_S3_ENDPOINT', `http://127.0.0.1:${address.port}`)
  vi.stubEnv('UI_COPY_S3_ACCESS_KEY_ID', 'fixture-access')
  vi.stubEnv('UI_COPY_S3_SECRET_ACCESS_KEY', 'fixture-secret')
  vi.mocked(headers).mockResolvedValue(
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/auth/password/reset' }),
  )

  try {
    const first = await getRequestConfig({ requestLocale: Promise.resolve(undefined) })
    commit = 'b'.repeat(40)
    const second = await getRequestConfig({ requestLocale: Promise.resolve(undefined) })
    expect(first.messages).toMatchObject({ auth: { passwordRecovery: { request: { submit: 'Erste Fassung' } } } })
    expect(second.messages).toMatchObject({ auth: { passwordRecovery: { request: { submit: 'Zweite Fassung' } } } })
  } finally {
    storage.close()
    await once(storage, 'close')
  }
})

it('fails the request when the active catalog cannot be read', async () => {
  const storage = createServer((_request, response) => {
    response.statusCode = 404
    response.end()
  })
  storage.listen(0, '127.0.0.1')
  await once(storage, 'listening')
  const address = storage.address()
  if (!address || typeof address === 'string') throw new Error('Test storage did not bind')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_S3_BUCKET', 'private-copy')
  vi.stubEnv('UI_COPY_S3_REGION', 'test-region')
  vi.stubEnv('UI_COPY_S3_ENDPOINT', `http://127.0.0.1:${address.port}`)
  vi.stubEnv('UI_COPY_S3_ACCESS_KEY_ID', 'fixture-access')
  vi.stubEnv('UI_COPY_S3_SECRET_ACCESS_KEY', 'fixture-secret')
  vi.mocked(headers).mockResolvedValue(
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/auth/password/reset' }),
  )

  try {
    await expect(getRequestConfig({ requestLocale: Promise.resolve(undefined) })).rejects.toThrow(
      'Could not read runtime Product UI Copy',
    )
  } finally {
    storage.close()
    await once(storage, 'close')
  }
})
