import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import InviteCompleteForm from '@/app/(frontend)/auth/invite/complete/InviteCompleteForm'
import { syntheticSessionClaims } from '../../../../../../fixtures/supabaseSession'

const expiredRecoveryHref = '/auth/password/reset?reason=expired'

const routerMock = vi.hoisted(() => ({
  replace: vi.fn(),
}))

const supabaseAuthMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  getClaims: vi.fn(),
  updateUser: vi.fn(),
}))

const hydrateSessionFromHashMock = vi.hoisted(() => vi.fn())

vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
}))

vi.mock('@/auth/utilities/supaBaseClient', () => ({
  createClient: () => ({
    auth: supabaseAuthMock,
  }),
}))

vi.mock('@/auth/utilities/hydrateSessionFromHash', () => ({
  hydrateSessionFromHash: hydrateSessionFromHashMock,
}))

describe('InviteCompleteForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hydrateSessionFromHashMock.mockResolvedValue(undefined)
    supabaseAuthMock.getClaims.mockResolvedValue(syntheticSessionClaims('account', 'invite'))
    supabaseAuthMock.getSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'invite',
          user: {
            id: 'account',
            app_metadata: {},
          },
        },
      },
    })
    supabaseAuthMock.updateUser.mockResolvedValue({ error: null })
  })

  it('redirects hash hydration errors to the reset request page', async () => {
    hydrateSessionFromHashMock.mockRejectedValueOnce(new Error('invalid session'))

    render(<InviteCompleteForm />)

    await waitFor(() => {
      expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref)
    })

    expect(supabaseAuthMock.getSession).not.toHaveBeenCalled()
    expect(screen.queryByText('invalid session')).not.toBeInTheDocument()
  })

  it('redirects missing sessions to the reset request page', async () => {
    supabaseAuthMock.getSession.mockResolvedValueOnce({ data: { session: null } })

    render(<InviteCompleteForm />)

    await waitFor(() => {
      expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref)
    })
    expect(screen.getByRole('button', { name: 'Set password' })).toBeDisabled()
  })

  it('redirects callback errors to the reset request page', async () => {
    render(<InviteCompleteForm error="otp_expired" />)

    await waitFor(() => {
      expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref)
    })

    expect(hydrateSessionFromHashMock).not.toHaveBeenCalled()
    expect(supabaseAuthMock.getSession).not.toHaveBeenCalled()
    expect(screen.queryByText('otp_expired')).not.toBeInTheDocument()
  })

  it('rejects an OAuth session already present on the invitation page', async () => {
    supabaseAuthMock.getClaims.mockResolvedValueOnce(syntheticSessionClaims('account', 'oauth'))
    render(<InviteCompleteForm />)
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
    expect(screen.getByRole('button', { name: 'Set password' })).toBeDisabled()
  })

  it.each([
    ['oauth', '13dabbd1-57d5-4e56-8298-9254fb93c77d'],
    ['invite', 'a2625a4a-7053-4329-b9ef-d3b9495e4d72'],
  ])('refuses to update a different %s session after the invitation loads', async (method, sessionId) => {
    render(<InviteCompleteForm />)
    const password = screen.getByLabelText('New password')
    await waitFor(() => expect(password).toBeEnabled())
    supabaseAuthMock.getClaims.mockResolvedValueOnce(syntheticSessionClaims('account', method, sessionId))
    fireEvent.change(password, { target: { value: 'PatientPass123' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'PatientPass123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
    expect(supabaseAuthMock.updateUser).not.toHaveBeenCalled()
  })

  it('keeps the password form enabled when an invite session exists', async () => {
    render(<InviteCompleteForm />)

    const passwordInput = await screen.findByLabelText('New password')

    await waitFor(() => {
      expect(passwordInput).toBeEnabled()
    })
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('autocomplete', 'new-password')
    expect(routerMock.replace).not.toHaveBeenCalled()
  })

  it('links invited patients to the patient login after setting their password', async () => {
    supabaseAuthMock.getSession.mockResolvedValueOnce({
      data: {
        session: {
          access_token: 'invite',
          user: {
            id: 'account',
            app_metadata: { user_type: 'patient' },
          },
        },
      },
    })

    render(<InviteCompleteForm />)

    const passwordInput = await screen.findByLabelText('New password')
    const confirmationInput = screen.getByLabelText('Confirm password')
    await waitFor(() => expect(passwordInput).toBeEnabled())

    fireEvent.change(passwordInput, { target: { value: 'PatientPass123' } })
    fireEvent.change(confirmationInput, { target: { value: 'PatientPass123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))

    const signInLink = await screen.findByRole('link', { name: 'Return to sign in' })
    expect(signInLink).toHaveAttribute('href', '/login/patient')
  })
})
