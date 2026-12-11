import { headers } from 'next/headers'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import getRequestConfig from '@/i18n/request'
import { previewStorage } from '../../fixtures/uiCopyStorage'

const findGlobal = vi.fn()
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ getPayload: async () => ({ findGlobal }) }))
vi.mock('@findmydoc-platform/ui-copy/de.json', () => ({
  default: { auth: { passwordRecovery: { request: { submit: 'Package fixture' } } } },
}))
vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('next-intl/server', () => ({ getRequestConfig: (configure: typeof getRequestConfig) => configure }))

const first = 'a'.repeat(40)
const second = 'b'.repeat(40)
const messages = (submit: string) => ({ auth: { passwordRecovery: { request: { submit } } } })
const request = (locale?: 'de' | 'en') => getRequestConfig({ locale, requestLocale: Promise.resolve(undefined) })
const resetHeaders = (path = '/auth/password/reset') =>
  new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': path })

beforeEach(() => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.mocked(headers).mockResolvedValue(resetHeaders())
  findGlobal.mockReset().mockResolvedValue({ activeCommit: first })
})

afterEach(() => vi.unstubAllEnvs())

it('uses packaged wording before Website Preview has an active delivery', async () => {
  vi.stubEnv('UI_COPY_S3_BUCKET', '')
  findGlobal.mockResolvedValue({})
  expect((await request()).messages).toEqual(messages('Package fixture'))
})

it('rejects a malformed stored reference before contacting the catalog bucket', async () => {
  vi.stubEnv('UI_COPY_S3_BUCKET', '')
  findGlobal.mockResolvedValue({ id: 1, activeCommit: 'invalid' })
  await expect(request()).rejects.toThrow('Invalid active Product UI Copy reference')
})

it('selects the active delivery for each new request, including explicit locale lookups', async () => {
  const storage = await previewStorage()
  try {
    storage.files.set(`/private-copy/catalogs/${first}/de.json`, JSON.stringify(messages('Erste Fassung')))
    storage.files.set(`/private-copy/catalogs/${first}/en.json`, JSON.stringify(messages('English fixture')))
    storage.files.set(`/private-copy/catalogs/${second}/de.json`, JSON.stringify(messages('Zweite Fassung')))
    expect((await request()).messages).toEqual(messages('Erste Fassung'))
    expect((await request('en')).messages).toEqual(messages('English fixture'))
    findGlobal.mockResolvedValue({ activeCommit: second })
    expect((await request()).messages).toEqual(messages('Zweite Fassung'))
    expect(findGlobal).toHaveBeenCalledWith(expect.objectContaining({ slug: 'uiCopyDelivery' }))
  } finally {
    await storage.close()
  }
})

it('rejects an active catalog without the German reset button message', async () => {
  const storage = await previewStorage()
  try {
    storage.files.set(`/private-copy/catalogs/${first}/de.json`, JSON.stringify({ auth: {} }))
    await expect(request()).rejects.toThrow('Invalid prepared Product UI Copy catalog')
  } finally {
    await storage.close()
  }
})

it('keeps explicit locale lookups available without request headers when runtime delivery is disabled', async () => {
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'false')
  vi.mocked(headers).mockRejectedValue(new Error('No request context'))
  expect((await request('de')).locale).toBe('de')
})

it.each([
  ['production', 'production', '/auth/password/reset'],
  ['production', 'preview', '/auth/password/reset'],
  ['preview', 'production', '/auth/password/reset'],
  ['preview', 'preview', '/login/patient'],
])('keeps %s / %s / %s on packaged wording', async (deployment, vercel, path) => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', deployment)
  vi.stubEnv('VERCEL_ENV', vercel)
  vi.mocked(headers).mockResolvedValue(resetHeaders(path))
  expect((await request()).messages).toEqual(messages('Package fixture'))
  expect(findGlobal).not.toHaveBeenCalled()
})

it('fails the request when the active catalog cannot be read', async () => {
  const storage = await previewStorage()
  try {
    await expect(request()).rejects.toThrow('Could not read runtime Product UI Copy')
  } finally {
    await storage.close()
  }
})
