import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { PatientVerificationForm } from '@/app/(frontend)/auth/confirm/PatientVerificationForm'
import { PatientVerificationResendForm } from '@/app/(frontend)/register/patient/PatientVerificationResendForm'

const confirmationCopy = {
  title: 'Verification fixture',
  description: 'Confirm the fixture email.',
  announcementPending: 'Confirming the fixture email.',
  invalid: 'The fixture confirmation link is no longer usable.',
  retry: 'The fixture confirmation is temporarily unavailable.',
  inquiryContinuation: 'Continue the saved fixture inquiry.',
  completed: 'Fixture confirmation is complete.',
  confirming: 'Confirming the fixture…',
  retryAction: 'Retry fixture confirmation',
  continueAction: 'Continue fixture inquiry',
  confirm: 'Confirm fixture email',
  resendLink: 'Resend fixture email',
  resendHref: '/en/register/patient#patient-verification-resend',
}

const resendCopy = {
  title: 'Resend fixture',
  description: 'Use the address registered in this test.',
  announcementPending: 'Submitting the fixture request.',
  success: 'The fixture request was accepted.',
  error: 'The fixture request failed.',
  email: 'Fixture email',
  emailValidation: {
    typeMismatch: 'The fixture email is malformed.',
    valueMissing: 'The fixture email is missing.',
  },
  requesting: 'Submitting the fixture…',
  submit: 'Submit fixture email',
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
describe('patient verification public forms', () => {
  test('announces confirmation while the request is pending', async () => {
    let finish!: (value: unknown) => void
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      ),
    )
    render(<PatientVerificationForm copy={confirmationCopy} csrf="offline-csrf" />)
    fireEvent.click(screen.getByRole('button', { name: confirmationCopy.confirm }))
    expect(screen.getByRole('status')).toHaveTextContent(confirmationCopy.announcementPending)
    expect(screen.getByRole('button', { name: confirmationCopy.confirming })).toBeDisabled()
    finish(Response.json({ code: 'VERIFICATION_TEMPORARILY_UNAVAILABLE' }, { status: 503 }))
    await waitFor(() => expect(screen.getByRole('button', { name: confirmationCopy.retryAction })).toBeEnabled())
    expect(screen.getByRole('alert')).toHaveTextContent(confirmationCopy.retry)
  })
  test('announces resend while the controlled email request is pending', async () => {
    let finish!: () => void
    render(
      <PatientVerificationResendForm
        copy={resendCopy}
        onRequest={() =>
          new Promise((resolve) => {
            finish = resolve
          })
        }
      />,
    )
    fireEvent.change(screen.getByRole('textbox', { name: resendCopy.email }), {
      target: { value: 'patient@example.test' },
    })
    fireEvent.click(screen.getByRole('button', { name: resendCopy.submit }))
    expect(screen.getByRole('status')).toHaveTextContent(resendCopy.announcementPending)
    finish()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(resendCopy.success))
    expect(screen.getByRole('textbox', { name: resendCopy.email })).toHaveValue('')
  })
  test.each([
    ['HTTP rejection', async () => Response.json({ error: 'Private fixture detail' }, { status: 403 })],
    [
      'network failure',
      async () => {
        throw new TypeError('Private fixture detail')
      },
    ],
  ] as const)('allows resend retry without exposing details after %s', async (_, fail) => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(fail)
      .mockResolvedValueOnce(Response.json({ success: true }))
    vi.stubGlobal('fetch', fetch)
    render(<PatientVerificationResendForm copy={resendCopy} initialEmail="patient@example.test" />)
    const email = screen.getByRole('textbox', { name: resendCopy.email })
    const submit = screen.getByRole('button', { name: resendCopy.submit })
    fireEvent.click(submit)
    expect(await screen.findByRole('alert')).toHaveTextContent(resendCopy.error)
    expect(screen.queryByText(/Private fixture detail/)).not.toBeInTheDocument()
    expect(email).toHaveValue('patient@example.test')
    fireEvent.click(submit)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(resendCopy.success))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(email).toHaveValue('')
  })
  test('offers email-only resend after invalid-submit, inline error, correction and submit', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ success: true }))
    vi.stubGlobal('fetch', fetch)
    render(<PatientVerificationResendForm copy={resendCopy} />)
    fireEvent.click(screen.getByRole('button', { name: resendCopy.submit }))
    const email = screen.getByRole('textbox', { name: resendCopy.email })
    expect(email.closest('form')).toHaveAttribute('method', 'post')
    expect(email.closest('form')).toHaveAttribute('action', '/api/auth/register/patient/resend')
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveAccessibleDescription(resendCopy.emailValidation.valueMissing)
    expect(email).toHaveFocus()
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.change(email, { target: { value: 'patient@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: resendCopy.submit }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(resendCopy.success))
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/auth/register/patient/resend',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'patient@example.test' }),
        redirect: 'error',
      }),
    )
    expect(email).toHaveValue('')
  })
  test.each([
    ['de', '/patient/inquiries'],
    ['en', '/en/patient/inquiries'],
  ] as const)('waits for the saved inquiry before navigating in %s', async (locale, path) => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    let finishContinuation!: (response: Response) => void
    const continuation = new Promise<Response>((resolve) => {
      finishContinuation = resolve
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ redirectTo: '/patient/inquiries', inquiryContinuationPending: true }))
      .mockReturnValueOnce(continuation)
    vi.stubGlobal('fetch', fetch)
    render(<PatientVerificationForm copy={confirmationCopy} csrf="offline-csrf" locale={locale} />)

    expect(fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: confirmationCopy.confirm }))
    const resume = await screen.findByRole('button', { name: confirmationCopy.continueAction })
    expect(screen.getByRole('status')).toHaveTextContent(confirmationCopy.inquiryContinuation)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(assign).not.toHaveBeenCalled()

    fireEvent.click(resume)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(fetch).toHaveBeenLastCalledWith(
      '/auth/callback',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ csrf: 'offline-csrf' }) }),
    )
    expect(assign).not.toHaveBeenCalled()

    finishContinuation(Response.json({ redirectTo: '/patient/inquiries' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(confirmationCopy.completed))
    expect(assign).toHaveBeenCalledWith(path)
  })
  test('keeps a network failure retryable and stops on an expired link', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json({ code: 'INVALID_OR_EXPIRED_LINK' }, { status: 400 }))
    vi.stubGlobal('fetch', fetch)
    render(<PatientVerificationForm copy={confirmationCopy} csrf="offline-csrf" />)
    fireEvent.click(screen.getByRole('button', { name: confirmationCopy.confirm }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(confirmationCopy.retry))
    fireEvent.click(screen.getByRole('button', { name: confirmationCopy.retryAction }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(confirmationCopy.invalid))
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith(
      '/auth/callback',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ csrf: 'offline-csrf' }) }),
    )
  })
  test('shows one neutral invalid state and a resend entry without account details', () => {
    render(<PatientVerificationForm copy={confirmationCopy} csrf={null} />)
    expect(screen.getByRole('alert')).toHaveTextContent(confirmationCopy.invalid)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: confirmationCopy.resendLink })).toHaveAttribute(
      'href',
      confirmationCopy.resendHref,
    )
  })
})
