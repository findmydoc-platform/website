import '@testing-library/jest-dom'
import { authCopySentences } from '@/features/uiCopy/patientAuthPresentation'
import de from '@findmydoc-platform/ui-copy/de.json'
import en from '@findmydoc-platform/ui-copy/en.json'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { afterEach, expect, test, vi } from 'vitest'
import { productionRelease, workspaceProvider } from '../../../../../../fixtures/workspaceSignIn'
import { RecoveryConfirmationForm } from '@/app/(frontend)/auth/confirm/RecoveryConfirmationForm'
import { ConfirmAuthLinkPage } from '@/app/(frontend)/auth/confirm/ConfirmAuthLinkPage'
import CompleteResetPage from '@/app/(frontend)/auth/password/reset/complete/page'
import {
  confirmedWebsiteRecovery,
  pendingWebsiteRecovery,
  setWebsiteRecoveryContext,
} from '@/auth/actions/websiteRecoveryContext'

const cookies = vi.hoisted(() => vi.fn())
const headers = vi.hoisted(() => vi.fn())
const find = vi.hoisted(() => vi.fn())
vi.mock('next/headers', () => ({ cookies, headers }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ getPayload: async () => ({ find }) }))
vi.mock('@/auth/actions/patientVerificationCompletion', () => ({ patientVerificationAuthority: vi.fn() }))
vi.mock('@/features/transactionalEmail/environment', () => ({ resolveTransactionalEmailEnvironment: () => 'test' }))
vi.mock('@/features/languageSwitch/LanguageSwitchRouteProvider.client', () => ({
  LanguageSwitchRoute: () => null,
  useLanguageSwitchRoute: () => undefined,
}))
vi.mock('@/features/uiCopy/passwordRecovery', () => ({
  recoveryConfirmationCopy: async () => confirmationCopy('en'),
  recoveryCompletionCopy: async () => ({
    ...en.auth.passwordRecovery.completion,
    shared: confirmationCopy('en').shared,
  }),
}))
vi.mock('@/features/uiCopy/patientVerification', () => ({}))
vi.mock('@/utilities/generateMeta', () => ({}))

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
  vi.unstubAllEnvs()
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

test.each([
  ['platform-recovery', 'production', 'findmydoc.eu', true, true],
  ['platform-recovery', 'production', 'retired.vercel.app', true, false],
  ['platform-recovery', 'production', 'findmydoc.eu', false, false],
  ['platform-recovery', 'preview', 'preview.findmydoc.eu', false, true],
  ['platform-recovery', 'development', 'localhost:3000', false, true],
  ['patient-recovery', 'production', 'retired.vercel.app', false, true],
] as const)(
  'checks both recovery screens for %s in %s at %s with staff password approval %s',
  async (flow, target, host, approved, allowed) => {
    const identity = await workspaceProvider(randomUUID(), 'staff@findmydoc.eu', target)
    identity.install()
    headers.mockResolvedValue(new Headers({ host }))
    find.mockResolvedValue({
      docs: approved
        ? [
            {
              id: 2,
              key: 'auth-workspace:v1:production:policy:current',
              data: { phase: 'password', release: productionRelease },
            },
          ]
        : [],
    })
    const keys = [{ version: 'offline', secret: randomUUID() }]
    vi.stubEnv('AUTH_RECOVERY_CORRELATION_KEYS_JSON', JSON.stringify({ environment: 'test', keys }))
    const context = pendingWebsiteRecovery(18, randomUUID(), flow, 'test', 'a'.repeat(56))
    const response = new NextResponse(null)
    cookies.mockResolvedValue(response.cookies)
    setWebsiteRecoveryContext(response, context, keys)
    const confirmation = render(
      await ConfirmAuthLinkPage({ locale: 'en', searchParams: Promise.resolve({ type: 'recovery' }) }),
    )
    if (!allowed) {
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toBeVisible()
    } else expect(screen.getByRole('button')).toBeEnabled()
    confirmation.unmount()
    setWebsiteRecoveryContext(response, confirmedWebsiteRecovery(context, randomUUID()), keys)
    const completion = render(await CompleteResetPage({ searchParams: Promise.resolve({}) }))
    const passwords = completion.container.querySelectorAll('input[type="password"]')
    if (!allowed) {
      expect(passwords).toHaveLength(0)
      expect(screen.getByRole('alert')).toBeVisible()
    } else expect(passwords).toHaveLength(2)
  },
)
