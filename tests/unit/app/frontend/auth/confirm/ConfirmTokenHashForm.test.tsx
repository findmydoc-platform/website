import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ConfirmTokenHashForm } from '@/app/(frontend)/auth/confirm/ConfirmTokenHashForm'

afterEach(() => {
  vi.unstubAllGlobals()
})

function confirm(type: 'invite' | 'recovery', response: Response) {
  const assign = vi.fn()
  vi.stubGlobal('location', { assign })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
  render(<ConfirmTokenHashForm type={type} />)
  fireEvent.click(screen.getByRole('button'))
  return assign
}

test.each([
  ['invite', '/auth/invite/complete'],
  ['recovery', '/auth/password/reset/complete'],
] as const)('continues %s confirmation at its matching destination', async (type, redirectTo) => {
  const assign = confirm(type, Response.json({ redirectTo }))

  await waitFor(() => expect(assign).toHaveBeenCalledWith(redirectTo))
  expect(fetch).toHaveBeenCalledWith(
    '/api/auth/callback',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      redirect: 'error',
    }),
  )
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([
  ['a network error', vi.fn().mockRejectedValueOnce(new TypeError('offline'))],
  ['an invitation destination', vi.fn().mockResolvedValueOnce(Response.json({ redirectTo: '/auth/invite/complete' }))],
] as const)('waits for a manual recovery retry after %s', async (_reason, fetch) => {
  const assign = vi.fn()
  vi.stubGlobal('location', { assign })
  fetch.mockResolvedValueOnce(Response.json({ redirectTo: '/auth/password/reset/complete' }))
  vi.stubGlobal('fetch', fetch)
  render(<ConfirmTokenHashForm type="recovery" />)
  const button = screen.getByRole('button')

  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(button).toBeDisabled()
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(button).toBeEnabled()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(assign).not.toHaveBeenCalled()

  fireEvent.click(button)
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/password/reset/complete'))
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([
  ['a password recovery destination', Response.json({ redirectTo: '/auth/password/reset/complete' })],
  ['a protocol-relative URL', Response.json({ redirectTo: '//example.org' })],
  ['a non-string destination', Response.json({ redirectTo: ['/auth/invite/complete'] })],
  ['a missing destination', Response.json({})],
  ['a null body', Response.json(null)],
  ['invalid JSON', new Response('{')],
  ['an unsuccessful status', Response.json({ redirectTo: '/auth/invite/complete' }, { status: 400 })],
] as const)('keeps the invitation retryable after %s', async (_reason, response) => {
  const assign = confirm('invite', response)

  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.getByRole('button')).toBeEnabled()
  expect(assign).not.toHaveBeenCalled()
})
