import '@testing-library/jest-dom'
import { authCopySentences } from '@/features/uiCopy/patientAuthPresentation'
import de from '@findmydoc-platform/ui-copy/de.json'
import en from '@findmydoc-platform/ui-copy/en.json'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  RecoveryPasswordView,
  ResetPasswordCompleteForm,
  type RecoveryPasswordResult,
} from '@/app/(frontend)/auth/password/reset/complete/ResetPasswordCompleteForm'
import { consumeAuthFlash } from '@/auth/utilities/authFlash'

const catalog = en.auth.passwordRecovery
const englishCopy = {
  ...catalog.completion,
  passwordHint: catalog.completion.shortPassword,
  shared: {
    invalidTitle: authCopySentences(catalog.shared.invalidLink, 'en')[0]!,
    invalidLink: catalog.shared.invalidLink,
    retry: catalog.shared.retry,
    requestLink: { href: '/en/auth/password/reset', label: catalog.shared.requestLink },
  },
}
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/auth/utilities/supaBaseClient', () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}))

function stubNavigation() {
  const assign = vi.fn()
  vi.stubGlobal('window', Object.create(window, { location: { value: { assign } } }))
  return assign
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})
describe('Website recovery password completion form', () => {
  test.each([false, true])('enables password completion only after hydration (resume=%s)', async (resume) => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) })
    vi.stubGlobal('fetch', fetch)
    const view = <ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="fixture" resume={resume} />
    const container = document.createElement('div')
    container.innerHTML = renderToString(view)
    const page = within(container)
    const submit = page.getByRole('button')
    const form = submit.closest('form')
    const inputs = container.querySelectorAll('input[type="password"]')
    const progress = container.querySelector('[aria-live="polite"]')

    expect(form).toHaveAttribute('method', 'post')
    expect(form).toHaveAttribute('action', '/auth/password/complete')
    expect(form?.querySelector('[formmethod], [formaction]')).toBeNull()
    expect(form).toHaveAttribute('aria-busy', 'false')
    expect(page.queryByRole('status')).toBeNull()
    expect(progress).toBeEmptyDOMElement()
    expect(inputs).toHaveLength(resume ? 0 : 2)
    const controls = [...inputs, submit]
    for (const control of controls) expect(control).toBeDisabled()

    document.body.appendChild(container)
    render(view, { container, hydrate: true })
    expect(progress).toBeEmptyDOMElement()
    for (const control of controls) expect(control).toBeEnabled()
    const password = 'OfflinePassword123'
    for (const input of inputs) fireEvent.change(input, { target: { value: password } })
    fireEvent.click(submit)
    expect(form).toHaveAttribute('aria-busy', 'true')
    expect(progress?.textContent).toMatch(/\S/)
    for (const control of controls) expect(control).toBeDisabled()
    await page.findByRole('alert')
    expect(progress).toBeEmptyDOMElement()
    for (const control of controls) expect(control).toBeEnabled()
    expect(fetch).toHaveBeenCalledWith(
      '/auth/password/complete',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(resume ? { csrf: 'fixture' } : { csrf: 'fixture', password, confirmPassword: password }),
      }),
    )
  })

  test.each([
    ['de', '/login/patient?status=recovery-complete', '/login/patient?status=recovery-complete'],
    ['en', '/login/patient?status=recovery-complete', '/en/login/patient?status=recovery-complete'],
    ['en', '/admin/login?status=recovery-complete', '/admin/login?status=recovery-complete'],
  ] as const)(
    'resumes sign-in for %s and %s without resending the password',
    async (locale, redirectTo, expectedPath) => {
      const assign = stubNavigation()
      const fetch = vi.fn().mockResolvedValue(Response.json({ redirectTo }))
      vi.stubGlobal('fetch', fetch)
      render(<ResetPasswordCompleteForm copy={englishCopy} locale={locale} csrf="offline-csrf" resume />)
      fireEvent.click(screen.getByRole('button'))
      await waitFor(() => expect(assign).toHaveBeenCalledWith(expectedPath))
      expect(fetch).toHaveBeenCalledWith(
        '/auth/password/complete',
        expect.objectContaining({ body: JSON.stringify({ csrf: 'offline-csrf' }) }),
      )
      expect(consumeAuthFlash()?.kind).toBe('password-reset-complete')
    },
  )

  test('continues a patient inquiry before reporting password reset success', async () => {
    const assign = stubNavigation()
    const redirectTo = '/login/patient?status=recovery-complete'
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ redirectTo, inquiryContinuationPending: true }))
      .mockResolvedValueOnce(Response.json({ redirectTo }))
    vi.stubGlobal('fetch', fetch)
    render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="offline-csrf" />)
    for (const label of ['New password', 'Confirm password'])
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'OfflinePassword123' } })
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/en/password/reset/complete?inquiry=continue'))
    expect(consumeAuthFlash()).toBeNull()
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(assign).toHaveBeenLastCalledWith('/en/login/patient?status=recovery-complete'))
    expect(fetch).toHaveBeenLastCalledWith(
      '/auth/password/complete',
      expect.objectContaining({ body: JSON.stringify({ csrf: 'offline-csrf' }) }),
    )
    expect(consumeAuthFlash()?.kind).toBe('password-reset-complete')
  })

  test.each([
    ['malformed JSON', new Response('invalid')],
    [
      'a non-boolean flag',
      Response.json({ redirectTo: '/login/patient?status=recovery-complete', inquiryContinuationPending: 'false' }),
    ],
    [
      'an admin inquiry',
      Response.json({ redirectTo: '/admin/login?status=recovery-complete', inquiryContinuationPending: true }),
    ],
    [
      'an extra redirect parameter',
      Response.json({ redirectTo: '/login/patient?status=recovery-complete&next=/admin' }),
    ],
    ['a rejected request', Response.json({ redirectTo: '/login/patient?status=recovery-complete' }, { status: 403 })],
  ] as const)('rejects %s without navigating or recording success', async (_, response) => {
    const assign = stubNavigation()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="offline-csrf" resume />)
    fireEvent.click(screen.getByRole('button'))
    await screen.findByRole('alert')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
    expect(consumeAuthFlash()).toBeNull()
  })

  test('accepts a replacement password after a network failure and a password rejection', async () => {
    const assign = stubNavigation()
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json({ code: 'PASSWORD_REJECTED' }, { status: 422 }))
      .mockResolvedValueOnce(Response.json({ redirectTo: '/login/patient?status=recovery-complete' }))
    vi.stubGlobal('fetch', fetch)
    render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="offline-csrf" />)
    const password = screen.getByLabelText('New password')
    const confirmation = screen.getByLabelText('Confirm password')
    for (const field of [password, confirmation]) fireEvent.change(field, { target: { value: 'OfflinePassword123' } })
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    const resubmit = await screen.findByRole('button', { name: 'Update password' })
    expect(password).toBeEnabled()
    expect(screen.getByRole('alert')).toBeVisible()
    expect(assign).not.toHaveBeenCalled()
    for (const field of [password, confirmation])
      fireEvent.change(field, { target: { value: 'ReplacementPassword123' } })
    fireEvent.click(resubmit)
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/en/login/patient?status=recovery-complete'))
    expect(fetch).toHaveBeenLastCalledWith(
      '/auth/password/complete',
      expect.objectContaining({
        body: JSON.stringify({
          csrf: 'offline-csrf',
          password: 'ReplacementPassword123',
          confirmPassword: 'ReplacementPassword123',
        }),
      }),
    )
  })

  test('announces progress outside the busy form until completion', async () => {
    let finish!: (result: RecoveryPasswordResult) => void
    const response = new Promise<RecoveryPasswordResult>((resolve) => {
      finish = resolve
    })
    const copy = { ...englishCopy, pending: 'Saving the new password' }
    const { container } = render(<RecoveryPasswordView available copy={copy} onComplete={() => response} />)
    const progress = container.querySelector('[aria-live="polite"]')
    expect(progress).toBeEmptyDOMElement()
    expect(progress).toHaveAttribute('aria-atomic', 'true')

    for (const label of ['New password', 'Confirm password'])
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'OfflinePassword123' } })
    const submit = screen.getByRole('button')
    fireEvent.click(submit)
    expect(submit.closest('form')).toHaveAttribute('aria-busy', 'true')
    expect(progress).toBeInTheDocument()
    expect(progress).toHaveAttribute('aria-live', 'polite')
    expect(progress).toHaveAttribute('aria-atomic', 'true')
    expect(progress?.closest('[aria-busy="true"]')).toBeNull()
    expect(progress).toHaveTextContent(copy.pending)

    finish('completed')
    expect(await screen.findByRole('status')).toBeVisible()
    expect(progress).toBeEmptyDOMElement()
  })

  test('announces validation and retries with supplied German wording', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) })
    vi.stubGlobal('fetch', fetch)
    const catalog = de.auth.passwordRecovery
    render(
      <ResetPasswordCompleteForm
        locale="de"
        csrf="offline-csrf"
        copy={{
          ...catalog.completion,
          passwordHint: catalog.completion.shortPassword,
          shared: {
            invalidTitle: authCopySentences(catalog.shared.invalidLink, 'de')[0]!,
            invalidLink: catalog.shared.invalidLink,
            retry: catalog.shared.retry,
            requestLink: { href: '/auth/password/reset', label: catalog.shared.requestLink },
          },
        }}
      />,
    )

    const password = screen.getByLabelText('Neues Passwort')
    const confirmation = screen.getByLabelText('Passwort bestätigen')
    const submit = screen.getByRole('button', { name: 'Passwort aktualisieren' })
    fireEvent.click(submit)
    expect(password).toHaveFocus()
    expect(password).toHaveAccessibleDescription(
      `${catalog.completion.shortPassword} ${catalog.completion.requiredPassword}`,
    )
    fireEvent.change(password, { target: { value: 'OfflinePassword123' } })
    fireEvent.change(confirmation, { target: { value: 'DifferentPassword123' } })
    fireEvent.click(submit)
    expect(confirmation).toHaveFocus()
    expect(confirmation).toHaveAccessibleDescription(/\S/)
    expect(fetch).not.toHaveBeenCalled()

    fireEvent.change(confirmation, { target: { value: 'OfflinePassword123' } })
    fireEvent.click(submit)
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })

  test('shows the same safe error without a completion grant', () => {
    const { container } = render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf={null} />)
    expect(screen.getByRole('alert')).toBeVisible()
    expect(container.querySelectorAll('input[type="password"]')).toHaveLength(0)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/en/auth/password/reset')
  })
  test('validates inline, keeps retry on this page, and submits only the bound completion request', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 503, json: async () => ({ code: 'RECOVERY_TEMPORARILY_UNAVAILABLE' }) })
    vi.stubGlobal('fetch', fetch)
    render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="offline-csrf" />)
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    const password = screen.getByLabelText('New password')
    expect(password).toHaveAttribute('aria-invalid', 'true')
    expect(password).toHaveFocus()
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.change(password, { target: { value: 'OfflinePassword123' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'DifferentPassword123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    expect(screen.getByLabelText('Confirm password')).toHaveFocus()
    expect(screen.getByLabelText('Confirm password')).toHaveAccessibleDescription(/\S/)
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'OfflinePassword123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(fetch).toHaveBeenLastCalledWith(
      '/auth/password/complete',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csrf: 'offline-csrf',
          password: 'OfflinePassword123',
          confirmPassword: 'OfflinePassword123',
        }),
        redirect: 'error',
      }),
    )
  })
  test('returns focus to the editable password field after each password rejection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 422, json: async () => ({ code: 'PASSWORD_REJECTED' }) }),
    )
    render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="offline-csrf" />)
    const password = screen.getByLabelText('New password')
    const confirmation = screen.getByLabelText('Confirm password')
    const submit = screen.getByRole('button', { name: 'Update password' })
    expect(password).not.toHaveFocus()

    for (const value of ['OfflinePassword123', 'DifferentPassword123']) {
      fireEvent.change(password, { target: { value } })
      fireEvent.change(confirmation, { target: { value } })
      submit.focus()
      fireEvent.click(submit)
      expect(password).toBeDisabled()
      await screen.findByRole('alert')
      expect(password).toBeEnabled()
      expect(password).toHaveFocus()
    }
  })
  test('discards password fields and provider details after a definitive link rejection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ code: 'INVALID_OR_EXPIRED_LINK', message: 'private-provider-detail' }),
      }),
    )
    const { container } = render(<ResetPasswordCompleteForm copy={englishCopy} locale="en" csrf="offline-csrf" />)
    for (const label of ['New password', 'Confirm password'])
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'OfflinePassword123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
    await screen.findByRole('alert')
    expect(container.querySelectorAll('input[type="password"]')).toHaveLength(0)
    expect(screen.queryByText('private-provider-detail')).not.toBeInTheDocument()
  })
})
