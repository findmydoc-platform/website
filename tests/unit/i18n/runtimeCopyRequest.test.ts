import { AsyncLocalStorage } from 'node:async_hooks'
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

// Vitest runs outside the Server Components dispatcher. Model React's per-render cache here only.
const renderCache = new AsyncLocalStorage<Map<unknown, Map<string, unknown>>>()
const render = <T>(lookup: () => T) => renderCache.run(new Map(), lookup)

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache:
    (read: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      const scope = renderCache.getStore()
      if (!scope) return read(...args)
      const entries = scope.get(read) ?? new Map<string, unknown>()
      scope.set(read, entries)
      const key = JSON.stringify(args)
      if (!entries.has(key)) entries.set(key, read(...args))
      return entries.get(key)
    },
}))

// Keep successful Next.js Data Cache reads across renders within a single test.
const dataCache = new Map<string, unknown>()
vi.mock('next/cache', () => ({
  unstable_cache:
    (read: (...args: unknown[]) => Promise<unknown>, parts: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([read.toString(), parts, args])
      if (!dataCache.has(key)) dataCache.set(key, await read(...args))
      return dataCache.get(key)
    },
}))

const first = 'a'.repeat(40)
const second = 'b'.repeat(40)
const messages = (submit: string) => ({ auth: { passwordRecovery: { request: { submit } } } })
const request = (locale?: 'de' | 'en') => getRequestConfig({ locale, requestLocale: Promise.resolve(undefined) })
const resetHeaders = (path = '/auth/password/reset') =>
  new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': path })

beforeEach(() => {
  dataCache.clear()
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_RUNTIME_PRODUCTION', 'false')
  vi.mocked(headers).mockResolvedValue(resetHeaders())
  findGlobal.mockReset().mockResolvedValue({ activeCommit: first })
})

afterEach(() => vi.unstubAllEnvs())

it('uses packaged wording before Website Preview has an active delivery', async () => {
  vi.stubEnv('S3_BUCKET', '')
  findGlobal.mockResolvedValue({})
  expect((await request()).messages).toEqual(messages('Package fixture'))
})

it('rejects a malformed stored reference before contacting the catalog bucket', async () => {
  vi.stubEnv('S3_BUCKET', '')
  findGlobal.mockResolvedValue({ id: 1, activeCommit: 'invalid' })
  await expect(request()).rejects.toThrow('Invalid active Product UI Copy reference')
})

it('keeps one active commit across locales until the next server render', async () => {
  const storage = await previewStorage()
  try {
    storage.files.set(`/private-copy/catalogs/${first}/de.json`, JSON.stringify(messages('Erste Fassung')))
    storage.files.set(`/private-copy/catalogs/${first}/en.json`, JSON.stringify(messages('English fixture')))
    storage.files.set(`/private-copy/catalogs/${second}/de.json`, JSON.stringify(messages('Zweite Fassung')))
    storage.files.set(`/private-copy/catalogs/${second}/en.json`, JSON.stringify(messages('Second revision')))

    await render(async () => {
      expect((await request()).messages).toEqual(messages('Erste Fassung'))
      findGlobal.mockResolvedValue({ activeCommit: second })
      expect((await request('en')).messages).toEqual(messages('English fixture'))
    })

    await render(async () => {
      expect((await request()).messages).toEqual(messages('Zweite Fassung'))
      expect((await request('en')).messages).toEqual(messages('Second revision'))
    })
  } finally {
    await storage.close()
  }
})

it('uses the same selected revision for German navigation and explicit English Copy on the public imprint', async ({
  onTestFinished,
}) => {
  const storage = await previewStorage()
  onTestFinished(storage.close)
  const catalog = (submit: string, clinicPartners: string) => ({
    ...messages(submit),
    website: { chrome: { navigation: { clinicPartners } } },
  })
  vi.mocked(headers).mockResolvedValue(resetHeaders('/imprint'))
  const oldGerman = catalog('Altes Formular', 'Klinikpartner A')
  const oldEnglish = catalog('Old form', 'Clinic partners A')
  const newGerman = catalog('Neues Formular', 'Klinikpartner B')
  const newEnglish = catalog('New form', 'Clinic partners B')
  storage.files.set(`/private-copy/catalogs/${first}/de.json`, JSON.stringify(oldGerman))
  storage.files.set(`/private-copy/catalogs/${first}/en.json`, JSON.stringify(oldEnglish))
  storage.files.set(`/private-copy/catalogs/${second}/de.json`, JSON.stringify(newGerman))
  storage.files.set(`/private-copy/catalogs/${second}/en.json`, JSON.stringify(newEnglish))

  await render(async () => {
    expect((await request()).messages).toEqual(oldGerman)
    findGlobal.mockResolvedValue({ activeCommit: second })
    expect((await request('en')).messages).toEqual(oldEnglish)
  })
  await render(async () => {
    expect((await request()).messages).toEqual(newGerman)
    expect((await request('en')).messages).toEqual(newEnglish)
  })
})

it('reads the active catalog for Website frontend routes', async ({ onTestFinished }) => {
  const storage = await previewStorage()
  onTestFinished(storage.close)
  const active = messages('Active catalog fixture')
  storage.files.set(`/private-copy/catalogs/${first}/de.json`, JSON.stringify(active))

  const live = [
    '/',
    '/en',
    '/home',
    '/about',
    '/cms-catalog-fixture',
    '/posts/article',
    '/en/posts/page/2',
    '/clinics/catalog-fixture',
    '/en/listing-comparison',
    '/patient/favorites',
    '/en/login/patient',
    '/login/clinic',
    '/register/patient',
    '/auth/en/confirm',
    '/auth/password/reset/complete',
    '/patient/inquiries',
    '/en/patient/inquiries/e163ead8-cc70-4157-b1df-e246d2b312f8',
    '/ui-copy-preview-guide',
  ]
  for (const pathname of live) {
    vi.mocked(headers).mockResolvedValue(resetHeaders(pathname))
    expect((await render(request)).messages, pathname).toEqual(active)
  }

  findGlobal.mockClear()
  const excluded = [
    '/admin',
    '/api/ui-copy/preview',
    '/next/preview',
    '/_next/static/catalog.js',
    '/ui-copy-preview/draft/home',
    '/ui-copy-review/commit/home',
  ]
  for (const pathname of excluded) {
    vi.mocked(headers).mockResolvedValue(resetHeaders(pathname))
    expect((await render(request)).messages, pathname).toEqual(messages('Package fixture'))
  }
  expect(findGlobal).not.toHaveBeenCalled()
})

it('reuses warm catalogs across renders and credential changes but separates locales and commits', async () => {
  const storage = await previewStorage()
  const german = `/private-copy/catalogs/${first}/de.json`
  const english = `/private-copy/catalogs/${first}/en.json`
  const updated = `/private-copy/catalogs/${second}/de.json`
  try {
    storage.files.set(german, JSON.stringify(messages('Erste Fassung')))
    storage.files.set(english, JSON.stringify(messages('English fixture')))
    storage.files.set(updated, JSON.stringify(messages('Zweite Fassung')))

    expect((await render(request)).messages).toEqual(messages('Erste Fassung'))
    storage.rotateCredentials()
    expect((await render(request)).messages).toEqual(messages('Erste Fassung'))
    expect(storage.requests).toEqual([german])

    expect((await render(() => request('en'))).messages).toEqual(messages('English fixture'))
    findGlobal.mockResolvedValue({ activeCommit: second })
    expect((await render(request)).messages).toEqual(messages('Zweite Fassung'))
    expect(storage.requests).toEqual([german, english, updated])
  } finally {
    await storage.close()
  }
})

it('reads a new catalog when the bucket or endpoint changes for the same commit and locale', async ({
  onTestFinished,
}) => {
  const storage = await previewStorage()
  onTestFinished(storage.close)
  const original = `/private-copy/catalogs/${first}/de.json`
  const alternate = `/alternate-copy/catalogs/${first}/de.json`
  storage.files.set(original, JSON.stringify(messages('Erste Quelle')))
  storage.files.set(alternate, JSON.stringify(messages('Anderer Bucket')))
  expect((await render(request)).messages).toEqual(messages('Erste Quelle'))

  vi.stubEnv('S3_BUCKET', 'alternate-copy')
  expect((await render(request)).messages).toEqual(messages('Anderer Bucket'))
  expect(storage.requests).toEqual([original, alternate])

  const other = await previewStorage()
  onTestFinished(other.close)
  vi.stubEnv('S3_BUCKET', 'alternate-copy')
  other.files.set(alternate, JSON.stringify(messages('Anderer Server')))
  expect((await render(request)).messages).toEqual(messages('Anderer Server'))
  expect((await render(request)).messages).toEqual(messages('Anderer Server'))
  expect(other.requests).toEqual([alternate])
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
  ['preview', 'preview', '/admin'],
])('keeps %s / %s / %s on packaged wording', async (deployment, vercel, path) => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', deployment)
  vi.stubEnv('VERCEL_ENV', vercel)
  vi.mocked(headers).mockResolvedValue(resetHeaders(path))
  expect((await request()).messages).toEqual(messages('Package fixture'))
  expect(findGlobal).not.toHaveBeenCalled()
})

it('reads published Copy on ordinary Production frontend routes when enabled', async ({ onTestFinished }) => {
  const storage = await previewStorage()
  onTestFinished(storage.close)
  const published = messages('Published production fixture')
  storage.files.set(`/private-copy/production/catalogs/${first}/de.json`, JSON.stringify(published))
  storage.files.set(`/private-copy/catalogs/${first}/de.json`, JSON.stringify(messages('Published preview fixture')))
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('UI_COPY_RUNTIME_PRODUCTION', 'true')
  vi.mocked(headers).mockResolvedValue(resetHeaders('/cms-catalog-fixture'))

  expect((await request()).messages).toEqual(published)
})

it('accepts a remote HTTPS endpoint in a deployed Preview build', async ({ onTestFinished }) => {
  const storage = await previewStorage()
  onTestFinished(storage.close)
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://storage.example.test')
  const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(messages('Approved over HTTPS')))
  try {
    expect((await request()).messages).toEqual(messages('Approved over HTTPS'))
    expect(send).toHaveBeenCalledWith(
      `https://storage.example.test/storage/v1/object/private-copy/catalogs/${first}/de.json`,
      expect.objectContaining({ cache: 'no-store', redirect: 'error' }),
    )
  } finally {
    send.mockRestore()
  }
})

it.each([
  ['test', 'http://storage.example.test'],
  ['test', 'http://localhost.example.test'],
  ['test', 'http://localhost@storage.example.test'],
  ['test', 'https://operator@storage.example.test'],
  ['test', 'https://storage.example.test?query=private'],
  ['test', 'https://storage.example.test#fragment'],
  ['test', 'https://storage.example.test/other-project'],
  ['test', 'https://storage.example.test/other-project/..'],
  ['production', 'http://localhost'],
] as const)('rejects unsafe storage endpoints before sending a request in %s (case %#)', async (mode, endpoint) => {
  const storage = await previewStorage()
  const send = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected storage request'))
  try {
    vi.stubEnv('NODE_ENV', mode)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', endpoint)
    await expect(request()).rejects.toThrow('Invalid runtime Product UI Copy storage endpoint')
    expect(send).not.toHaveBeenCalled()
  } finally {
    send.mockRestore()
    await storage.close()
  }
})

it.each(['../other', 'private-copy/other', 'private-copy?query', '%2e%2e'])(
  'rejects a bucket setting that could change the storage path (case %#)',
  async (bucket) => {
    const storage = await previewStorage()
    try {
      vi.stubEnv('S3_BUCKET', bucket)
      await expect(request()).rejects.toThrow('Invalid runtime Product UI Copy storage bucket')
      expect(storage.requests).toEqual([])
    } finally {
      await storage.close()
    }
  },
)

it('fails the request when the active catalog cannot be read', async () => {
  const storage = await previewStorage()
  try {
    await expect(request()).rejects.toThrow('Could not read runtime Product UI Copy')
  } finally {
    await storage.close()
  }
})
