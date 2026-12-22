import '@testing-library/jest-dom'
import { authCopySentences } from '@/features/uiCopy/patientAuthPresentation'
import de from '@findmydoc-platform/ui-copy/de.json'
import en from '@findmydoc-platform/ui-copy/en.json'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { RecoveryConfirmationForm } from '@/app/(frontend)/auth/confirm/RecoveryConfirmationForm'

function confirmationCopy(locale: 'de' | 'en') {
  const catalog = (locale === 'en' ? en : de).auth.passwordRecovery
  return {
    ...catalog.confirmation,
    shared: {
      invalidTitle: authCopySentences(catalog.shared.invalidLink, locale)[0]!,
      invalidLink: catalog.shared.invalidLink,
      retry: catalog.shared.retry,
      requestLink: {
        href: locale === 'en' ? '/en/auth/password/reset' : '/auth/password/reset',
        label: catalog.shared.requestLink,
      },
    },
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test.each([
  ['de', '/auth/password/reset/complete'],
  ['en', '/auth/en/password/reset/complete'],
] as const)('opens the %s completion page only after an explicit retry succeeds', async (locale, path) => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ redirectTo: '/auth/password/reset/complete' }))
  vi.stubGlobal('fetch', fetch)
  render(<RecoveryConfirmationForm copy={confirmationCopy(locale)} locale={locale} csrf="offline-csrf" />)
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByRole('button')).toBeDisabled()
  expect(screen.getByRole('status').textContent ?? '').toMatch(/\S/)
  await screen.findByRole('alert')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(assign).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button'))
  await waitFor(() => expect(assign).toHaveBeenCalledWith(path))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(fetch).toHaveBeenLastCalledWith(
    '/auth/callback?flow=recovery',
    expect.objectContaining({ body: JSON.stringify({ csrf: 'offline-csrf' }) }),
  )
})

test('allows another attempt after a network error and stops on an unexpected destination', async () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ redirectTo: '/auth/en/password/reset/complete' }))
  vi.stubGlobal('fetch', fetch)
  render(<RecoveryConfirmationForm copy={confirmationCopy('en')} locale="en" csrf="offline-csrf" />)

  fireEvent.click(screen.getByRole('button', { name: 'Confirm recovery' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  await screen.findByRole('alert')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getByRole('link')).toHaveAttribute('href', '/en/auth/password/reset')
  expect(assign).not.toHaveBeenCalled()
})

test('shares safe error and request entry for invalid recovery', () => {
  render(<RecoveryConfirmationForm locale="de" csrf={null} copy={confirmationCopy('de')} />)
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getByRole('link')).toHaveAttribute('href', '/auth/password/reset')
})
