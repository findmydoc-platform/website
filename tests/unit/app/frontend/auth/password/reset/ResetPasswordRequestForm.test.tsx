import '@testing-library/jest-dom'
import en from '@findmydoc-platform/ui-copy/en.json'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test.each([
  [400, 'test-invalid-email'],
  [503, 'test-retry'],
] as const)('shows a safe error after HTTP %i and acknowledges a successful retry', async (status, message) => {
  const providerDetail = 'synthetic-private-provider-detail'
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ error: providerDetail }, { status }))
    .mockResolvedValueOnce(Response.json({ success: true }))
  vi.stubGlobal('fetch', fetch)
  render(
    <ResetPasswordRequestForm
      copy={{
        ...en.auth.passwordRecovery.request,
        successTitle: en.auth.passwordRecovery.request.pageTitle,
        invalidRequest: 'test-invalid-email',
        unavailable: 'test-retry',
      }}
      languageSwitch={{ locale: 'en', targets: {} }}
    />,
  )

  const email = screen.getByRole('textbox', { name: 'Email' })
  expect(email.closest('form')).toHaveAttribute('method', 'post')
  expect(email.closest('form')).toHaveAttribute('action', '/api/auth/password/reset')
  fireEvent.change(email, { target: { value: 'patient@example.test' } })
  const submit = screen.getByRole('button')
  fireEvent.click(submit)

  const alert = await screen.findByRole('alert')
  expect(alert).toBeVisible()
  expect(alert).toHaveTextContent(message)
  expect(screen.queryByText(providerDetail)).not.toBeInTheDocument()
  expect(email).toHaveValue('patient@example.test')
  expect(submit).toBeEnabled()

  fireEvent.click(submit)
  expect(await screen.findByRole('status')).toBeVisible()
  expect(screen.getByRole('heading')).toHaveFocus()
  expect(email).toHaveValue('')
  expect(email).toBeDisabled()
  expect(submit).toBeDisabled()
  expect(JSON.parse(String(fetch.mock.lastCall?.[1]?.body))).toEqual({ email: 'patient@example.test', locale: 'en' })
})
