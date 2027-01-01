import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import InviteCompleteForm from '@/app/(frontend)/auth/invite/complete/InviteCompleteForm'
import { syntheticSessionClaims } from '../../../../../../fixtures/supabaseSession'

const expiredRecoveryHref = '/auth/password/reset?reason=expired'

const routerMock = vi.hoisted(() => ({
  replace: vi.fn(),
}))

const supabaseAuthMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  getClaims: vi.fn(),
  setSession: vi.fn(),
  updateUser: vi.fn(),
}))

const verifiedUser = vi.hoisted(() => vi.fn())
const verifiedClaims = vi.hoisted(() => vi.fn())
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/auth/utilities/supaBaseServer', () => ({
  createVerificationClient: () => ({ auth: { getUser: verifiedUser, getClaims: verifiedClaims } }),
}))

const account = '6b10eab7-9e75-439e-90d9-75422c2187fc'
const invitation = createHash('sha256')
  .update(JSON.stringify([account, '13dabbd1-57d5-4e56-8298-9254fb93c77d']))
  .digest('hex')

function setNewPassword() {
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'PatientPass123' } })
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'PatientPass123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
}

vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
}))

vi.mock('@/auth/utilities/supaBaseClient', () => ({
  createClient: () => ({
    auth: supabaseAuthMock,
  }),
}))

describe('InviteCompleteForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verifiedUser.mockResolvedValue({ data: { user: { id: account, app_metadata: { user_type: 'patient' } } } })
    verifiedClaims.mockResolvedValue(syntheticSessionClaims(account, 'invite'))
    vi.stubGlobal('crypto', webcrypto)
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'offline')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => Response.json({ id: account })),
    )
    window.history.replaceState({}, '', '/auth/invite/complete#access_token=invite&refresh_token=offline&type=invite')
    supabaseAuthMock.setSession.mockResolvedValue({
      data: { session: { access_token: 'invite', user: { id: account } } },
      error: null,
    })
    supabaseAuthMock.getClaims.mockResolvedValue(syntheticSessionClaims(account, 'invite'))
    supabaseAuthMock.getSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'invite',
          user: {
            id: account,
            app_metadata: {},
          },
        },
      },
    })
    supabaseAuthMock.updateUser.mockResolvedValue({ error: null })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it.each(['fragment', 'callback', 'submission'] as const)(
    'rejects a stale staff invitation at %s even with a patient browser session',
    async (step) => {
      if (step === 'callback') window.history.replaceState({}, '', '/auth/invite/complete#invitation=' + invitation)
      verifiedUser.mockResolvedValue({ data: { user: { id: account, app_metadata: { user_type: 'platform' } } } })
      if (step !== 'submission') vi.stubEnv('RELEASE_VERSION', 'v1.0.0')
      render(<InviteCompleteForm />)
      if (step === 'submission') {
        await waitFor(() => expect(screen.getByLabelText('New password')).toBeEnabled())
        vi.stubEnv('RELEASE_VERSION', 'v1.0.0')
        setNewPassword()
      }
      await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
      if (step !== 'submission') expect(supabaseAuthMock.setSession).not.toHaveBeenCalled()
      expect(screen.getByLabelText('New password')).toBeDisabled()
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('lets the same tab retry when the server cannot verify the email session', async () => {
    verifiedClaims.mockResolvedValueOnce({ data: null, error: { status: 503 } })
    render(<InviteCompleteForm />)
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(supabaseAuthMock.setSession).not.toHaveBeenCalled()
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByLabelText('New password')).toBeEnabled())
    expect(routerMock.replace).not.toHaveBeenCalled()
  })

  it('rejects a provider response that omits the account classification after staff password closure', async () => {
    verifiedUser.mockResolvedValueOnce({ data: { user: { id: account } } })
    vi.stubEnv('RELEASE_VERSION', 'v1.0.0')
    render(<InviteCompleteForm />)
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
    expect(supabaseAuthMock.setSession).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['subject', 'session', 'oauth'])(
    'requires the server to confirm the same invitation %s when saving',
    async (change) => {
      render(<InviteCompleteForm />)
      await waitFor(() => expect(screen.getByLabelText('New password')).toBeEnabled())
      verifiedClaims.mockResolvedValueOnce(
        syntheticSessionClaims(
          change === 'subject' ? 'different' : account,
          change === 'oauth' ? 'oauth' : 'invite',
          change === 'session' ? 'a2625a4a-7053-4329-b9ef-d3b9495e4d72' : undefined,
        ),
      )
      setNewPassword()
      await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('refuses to adopt the session installed in another tab before initialization', async () => {
    supabaseAuthMock.getClaims
      .mockResolvedValueOnce(syntheticSessionClaims(account, 'invite'))
      .mockResolvedValueOnce(syntheticSessionClaims(account, 'invite', 'a2625a4a-7053-4329-b9ef-d3b9495e4d72'))
    render(<InviteCompleteForm />)
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
    expect(screen.getByRole('button')).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['', '#invitation=' + 'b'.repeat(64)])(
    'does not adopt an unrelated cookie session when the handoff is wrong (%s)',
    async (hash) => {
      window.history.replaceState({}, '', '/auth/invite/complete' + hash)
      render(<InviteCompleteForm />)
      await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
      expect(screen.getByRole('button')).toBeDisabled()
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('accepts a confirmed invitation and pins a refreshed token for the same session when saving', async () => {
    window.history.replaceState({}, '', '/auth/invite/complete#invitation=' + invitation)
    render(<InviteCompleteForm />)
    await waitFor(() => expect(screen.getByLabelText('New password')).toBeEnabled())
    expect(window.location.hash).toBe('')
    expect(supabaseAuthMock.setSession).not.toHaveBeenCalled()
    supabaseAuthMock.getSession.mockResolvedValueOnce({
      data: { session: { access_token: 'refreshed', user: { id: account } } },
    })
    setNewPassword()
    await screen.findByRole('link', { name: 'Return to sign in' })
    expect(supabaseAuthMock.getClaims).toHaveBeenLastCalledWith('refreshed')
    expect(fetch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ Authorization: 'Bearer refreshed' }),
        body: JSON.stringify({ password: 'PatientPass123' }),
      }),
    )
    expect(supabaseAuthMock.updateUser).not.toHaveBeenCalled()
  })

  it.each(['invite-link', 'server-callback', 'install-session'])(
    'retries a temporary %s error without adopting another session',
    async (failure) => {
      if (failure === 'server-callback')
        window.history.replaceState({}, '', '/auth/invite/complete#invitation=' + invitation)
      if (failure === 'install-session')
        supabaseAuthMock.setSession.mockResolvedValueOnce({ data: { session: null }, error: { status: 503 } })
      else supabaseAuthMock.getClaims.mockResolvedValueOnce({ data: null, error: { status: 503 } })
      render(<InviteCompleteForm />)
      const input = screen.getByLabelText('New password')
      expect(await screen.findByRole('alert')).toBeVisible()
      expect(input).toBeDisabled()
      expect(window.location.hash).toBe('')
      expect(routerMock.replace).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(input).toBeEnabled())
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(supabaseAuthMock.setSession).toHaveBeenCalledTimes(
        failure === 'server-callback' ? 0 : failure === 'install-session' ? 2 : 1,
      )
    },
  )
  it('reports a pending retry and focuses the password when verification succeeds', async () => {
    let release!: () => void
    const pending = new Promise<ReturnType<typeof syntheticSessionClaims>>((resolve) => {
      release = () => resolve(syntheticSessionClaims(account, 'invite'))
    })
    supabaseAuthMock.getClaims
      .mockResolvedValueOnce({ data: null, error: { status: 503 } })
      .mockReturnValueOnce(pending)
    render(<InviteCompleteForm />)
    const button = await screen.findByRole('button', { name: 'Try again' })
    const input = screen.getByLabelText('New password')
    button.focus()
    fireEvent.click(button)
    expect(await screen.findByRole('status')).toBeVisible()
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(input).toBeDisabled()
    fireEvent.click(button)
    expect(supabaseAuthMock.getClaims).toHaveBeenCalledTimes(2)
    release()
    await waitFor(() => expect(input).toHaveFocus())
    expect(input).toBeEnabled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('does not reinstall the link over a different session during a manual retry', async () => {
    supabaseAuthMock.getSession.mockResolvedValueOnce({ error: { status: 503 }, data: { session: null } })
    render(<InviteCompleteForm />)
    await screen.findByRole('alert')
    supabaseAuthMock.getClaims.mockResolvedValueOnce(
      syntheticSessionClaims(account, 'invite', 'a2625a4a-7053-4329-b9ef-d3b9495e4d72'),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
    expect(supabaseAuthMock.setSession).toHaveBeenCalledOnce()
    expect(screen.getByLabelText('New password')).toBeDisabled()
  })
  it.each([
    { code: 'same_password' },
    { code: 'weak_password' },
    { code: 422, error_code: 'same_password' },
    { code: 422, error_code: 'weak_password' },
  ])('marks and focuses the field for %s without exposing provider details', async (detail) => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ ...detail, message: 'private-provider-detail' }, { status: 422 }),
    )
    render(<InviteCompleteForm />)
    const input = screen.getByLabelText('New password')
    await waitFor(() => expect(input).toBeEnabled())
    setNewPassword()
    await waitFor(() => expect(input).toHaveFocus())
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription()
    expect(screen.queryByText('private-provider-detail')).not.toBeInTheDocument()
    expect(routerMock.replace).not.toHaveBeenCalled()
  })

  it('does not blame the password when a service error returns a rejection code', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ code: 'weak_password' }, { status: 503 }))
    render(<InviteCompleteForm />)
    const input = screen.getByLabelText('New password')
    await waitFor(() => expect(input).toBeEnabled())
    setNewPassword()
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(input).not.toHaveAttribute('aria-invalid', 'true')
    expect(input).toBeEnabled()
    expect(input).toHaveValue('PatientPass123')
    fireEvent.click(screen.getByRole('button'))
    await screen.findByRole('link', { name: 'Return to sign in' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('keeps entered values available for a manual retry if claims verification is temporarily unavailable', async () => {
    render(<InviteCompleteForm />)
    const input = screen.getByLabelText('New password')
    await waitFor(() => expect(input).toBeEnabled())
    supabaseAuthMock.getClaims.mockResolvedValueOnce({ data: null, error: { status: 503 } })
    setNewPassword()
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(input).toBeEnabled()
    expect(input).toHaveValue('PatientPass123')
    expect(fetch).not.toHaveBeenCalled()
    expect(routerMock.replace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button'))
    await screen.findByRole('link', { name: 'Return to sign in' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('redirects hash hydration errors to the reset request page', async () => {
    supabaseAuthMock.setSession.mockRejectedValueOnce(new Error('invalid session'))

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

    expect(supabaseAuthMock.setSession).not.toHaveBeenCalled()
    expect(supabaseAuthMock.getSession).not.toHaveBeenCalled()
    expect(screen.queryByText('otp_expired')).not.toBeInTheDocument()
  })

  it('rejects an OAuth session already present on the invitation page', async () => {
    supabaseAuthMock.getClaims.mockResolvedValueOnce(syntheticSessionClaims(account, 'oauth'))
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
    supabaseAuthMock.getClaims.mockResolvedValueOnce(syntheticSessionClaims(account, method, sessionId))
    fireEvent.change(password, { target: { value: 'PatientPass123' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'PatientPass123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(expiredRecoveryHref))
    expect(fetch).not.toHaveBeenCalled()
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
            id: account,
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
