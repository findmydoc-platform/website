import { afterEach, expect, test, vi } from 'vitest'
import { confirmPatientEmail } from '@/auth/browser/confirmPatientEmail'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('confirms the patient email with the CSRF token and same-origin credentials without following redirects', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ redirectTo: '/patient/inquiries' }))
  vi.stubGlobal('fetch', fetch)

  await expect(confirmPatientEmail('fixture-csrf')).resolves.toBe('completed')
  expect(fetch).toHaveBeenCalledWith(
    '/auth/callback',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csrf: 'fixture-csrf' }),
      redirect: 'error',
    }),
  )
})

test.each([
  ['a rejected request', Response.json({ redirectTo: '/patient/inquiries' }, { status: 403 })],
  ['invalid JSON', new Response('unavailable')],
  ['a missing redirect', Response.json({})],
  ['an external redirect', Response.json({ redirectTo: 'https://example.test/patient/inquiries' })],
  ['a localized redirect', Response.json({ redirectTo: '/en/patient/inquiries' })],
  [
    'an invalid continuation flag',
    Response.json({ redirectTo: '/patient/inquiries', inquiryContinuationPending: 'false' }),
  ],
] as const)('rejects %s instead of completing verification', async (_, response) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

  await expect(confirmPatientEmail('fixture-csrf')).resolves.toBe('invalid')
})
