import { afterEach, expect, test, vi } from 'vitest'
import { confirmPasswordRecovery } from '@/auth/browser/confirmPasswordRecovery'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('confirms recovery only through the protected callback and returns no redirect URL', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ redirectTo: '/auth/password/reset/complete' }))
  vi.stubGlobal('fetch', fetch)

  await expect(confirmPasswordRecovery('offline-csrf')).resolves.toBe('confirmed')
  expect(fetch).toHaveBeenCalledWith(
    '/auth/callback?flow=recovery',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csrf: 'offline-csrf' }),
      redirect: 'error',
    }),
  )
})

test.each([
  ['malformed JSON', new Response('not JSON')],
  ['missing destination', Response.json({})],
  ['external destination', Response.json({ redirectTo: 'https://example.test/auth/password/reset/complete' })],
  ['localized destination', Response.json({ redirectTo: '/auth/en/password/reset/complete' })],
  ['failed request', Response.json({ redirectTo: '/auth/password/reset/complete' }, { status: 403 })],
] as const)('rejects a recovery response with %s', async (_, response) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

  await expect(confirmPasswordRecovery('offline-csrf')).resolves.toBe('invalid')
})

test.each([
  ['the callback is unavailable', vi.fn().mockResolvedValue(new Response(null, { status: 503 }))],
  ['the network request fails', vi.fn().mockRejectedValue(new TypeError('offline'))],
] as const)('allows a manual retry when %s', async (_, fetch) => {
  vi.stubGlobal('fetch', fetch)

  await expect(confirmPasswordRecovery('offline-csrf')).resolves.toBe('retry')
  expect(fetch).toHaveBeenCalledTimes(1)
})
