import { afterEach, expect, test, vi } from 'vitest'

import { requestPasswordReset } from '@/auth/browser/requestPasswordReset'

afterEach(() => {
  vi.unstubAllGlobals()
})

test.each([{ email: 'person@example.test' }, { email: 'person@example.test', locale: 'de' }] as const)(
  'posts only the supplied reset fields %o with same-origin credentials',
  async (fields) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ success: true }))
    vi.stubGlobal('fetch', fetch)
    const input = { ...fields, redirectTo: 'https://example.test/other' }

    await expect(requestPasswordReset(input)).resolves.toBeUndefined()

    const [path, init] = fetch.mock.calls[0]!
    const request = new Request(new URL(String(path), 'https://example.test'), init)
    expect(request.url).toBe('https://example.test/api/auth/password/reset')
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('same-origin')
    expect(request.headers.get('content-type')).toBe('application/json')
    expect(await request.json()).toEqual(fields)
  },
)

test.each([
  [400, 'invalid-email'],
  [429, 'retry'],
  [503, 'retry'],
] as const)('maps HTTP %i to %s without exposing account details', async (status, failure) => {
  const response = Response.json({ error: 'synthetic-private-provider-detail' }, { status })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

  await expect(requestPasswordReset({ email: 'person@example.test' })).resolves.toBe(failure)
})

test('allows another reset request after a network failure without propagating the exception', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('synthetic-private-network-detail')))

  await expect(requestPasswordReset({ email: 'person@example.test' })).resolves.toBe('retry')
})
