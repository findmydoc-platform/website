import '@testing-library/jest-dom'
import { within } from '@testing-library/react'
import { JSDOM } from 'jsdom'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { redirect } from 'next/navigation'
import LoginPage from '@/app/(frontend)/admin/login/page'
import { getLocalPlatformStaffUserState, type LocalPlatformStaffUserState } from '@/auth/utilities/firstAdminCheck'
import { extractSupabaseUserData } from '@/auth/utilities/jwtValidation'
import { findUserBySupabaseId } from '@/auth/utilities/userLookup'
import { staffLoginMethods } from '@/auth/workspace/staffPolicy'
import { HOLDING_VIEW_REQUEST_HEADER } from '@/features/temporaryLandingMode'
import type { PlatformStaff } from '@/payload-types'
import { mockUsers } from '../../../../helpers/mockUsers'

const headers = vi.hoisted(() => vi.fn())
const warning = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('test-redirect')
  }),
  useRouter: vi.fn(),
}))
vi.mock('next/headers', () => ({ headers }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ getPayload: async () => ({ logger: { warn: warning } }) }))
vi.mock('@/auth/utilities/firstAdminCheck', () => ({ getLocalPlatformStaffUserState: vi.fn() }))
vi.mock('@/auth/utilities/jwtValidation', () => ({ extractSupabaseUserData: vi.fn() }))
vi.mock('@/auth/utilities/userLookup', () => ({ findUserBySupabaseId: vi.fn() }))
vi.mock('@/auth/workspace/staffPolicy', { spy: true })

const staff = { supabaseUserId: 'user-2', userType: 'platform', userEmail: 'platform@findmydoc.eu' } as const
const ready = { status: 'has_platform_staff', hasPlatformAdmin: true } as const

function preview() {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_offlinepreview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://preview.findmydoc.eu')
  headers.mockResolvedValue(new Headers({ host: 'preview.findmydoc.eu' }))
}

function renderPage(page: Awaited<ReturnType<typeof LoginPage>>) {
  return within(new JSDOM(renderToStaticMarkup(page)).window.document.body)
}

function expectPasswordForm(screen: ReturnType<typeof renderPage>) {
  expect(screen.getByRole('textbox')).toHaveAttribute('type', 'email')
  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password')
  expect(screen.getByRole('button')).toHaveAttribute('type', 'submit')
  expect(screen.getByRole('link')).toHaveAttribute('href', '/auth/password/reset')
}

describe('Admin LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const key of [
      'VERCEL',
      'VERCEL_ENV',
      'VERCEL_TARGET_ENV',
      'VERCEL_DEPLOYMENT_ID',
      'RELEASE_VERSION',
      'NEXT_PUBLIC_DEPLOYMENT_ENV',
      'NEXT_PUBLIC_VERCEL_ENV',
      'GOOGLE_WORKSPACE_PREVIEW_ENABLED',
    ])
      vi.stubEnv(key, undefined)
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'http://localhost:3000')
    headers.mockResolvedValue(new Headers({ host: 'localhost:3000' }))
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    vi.mocked(findUserBySupabaseId).mockResolvedValue(null)
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue(ready)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([
    ['auth_callback_failed', true],
    ['untrusted', false],
  ] as const)('only shows a safe warning for a recognized callback outcome (%s)', async (message, visible) => {
    const screen = renderPage(await LoginPage({ searchParams: Promise.resolve({ message }) }))
    expectPasswordForm(screen)
    if (visible) expect(screen.getByRole('alert')).toBeVisible()
    else expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(message)).toBeNull()
  })

  it.each([
    ['development', { status: 'no_platform_staff' }, 'no_platform_staff', {}],
    ['test', { status: 'no_platform_staff' }, 'no_platform_staff', {}],
    ['test', { status: 'has_platform_staff', hasPlatformAdmin: false }, 'no_platform_admins', {}],
    [
      'preview',
      { status: 'no_login_capable_platform_staff', hasPlatformAdmin: true },
      'no_login_capable_platform_staff',
      { hasPlatformAdmin: true },
    ],
    [
      'test',
      { status: 'check_failed', reason: 'payload_check_failed' },
      'platform_admin_check_failed',
      { reason: 'payload_check_failed' },
    ],
  ] as const)(
    'keeps sign-in available in %s and records the relevant admin warning for %j',
    async (target, state, event, details) => {
      if (target === 'preview') preview()
      else vi.stubEnv('DEPLOYMENT_ENVIRONMENT', target)
      vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue(state)
      const screen = renderPage(await LoginPage())
      expectPasswordForm(screen)
      expect(redirect).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(warning).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          component: 'admin-login',
          scope: 'auth.admin_login',
          event: 'auth.admin_login.' + event,
          ...details,
        }),
        expect.any(String),
      )
    },
  )

  it.each(['development', 'preview'])(
    'redirects an existing %s staff session without loading the form',
    async (target) => {
      if (target === 'preview') preview()
      else vi.stubEnv('DEPLOYMENT_ENVIRONMENT', target)
      vi.mocked(extractSupabaseUserData).mockResolvedValue(staff)
      vi.mocked(findUserBySupabaseId).mockResolvedValue({
        ...mockUsers.platform(2),
        supabaseUserId: staff.supabaseUserId,
        email: staff.userEmail,
      } as PlatformStaff)
      await expect(LoginPage()).rejects.toThrow('test-redirect')
      expect(findUserBySupabaseId).toHaveBeenCalledWith(expect.any(Object), staff)
      expect(redirect).toHaveBeenCalledWith('/admin')
      expect(getLocalPlatformStaffUserState).not.toHaveBeenCalled()
      expect(staffLoginMethods).not.toHaveBeenCalled()
    },
  )

  it('does not redirect a platform session outside the findmydoc.eu email domain', async () => {
    vi.mocked(extractSupabaseUserData).mockResolvedValue({ ...staff, userEmail: 'platform@example.com' })
    const screen = renderPage(await LoginPage())
    expect(findUserBySupabaseId).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeVisible()
    expect(warning).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'auth.admin_login.platform_user.invalid_email_domain',
        supabaseUserIdHash: expect.any(String),
        userEmailHash: expect.any(String),
      }),
      expect.any(String),
    )
  })

  it('does not redirect when a patient session is active', async () => {
    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      ...staff,
      userType: 'patient',
      userEmail: 'patient@example.com',
    })
    const screen = renderPage(await LoginPage())
    expect(redirect).not.toHaveBeenCalled()
    expectPasswordForm(screen)
  })

  it.each(['development', 'preview'])(
    'shows a warning without redirecting when the staff account is missing in %s',
    async (target) => {
      if (target === 'preview') preview()
      else vi.stubEnv('DEPLOYMENT_ENVIRONMENT', target)
      vi.mocked(extractSupabaseUserData).mockResolvedValue(staff)
      const screen = renderPage(await LoginPage())
      expect(redirect).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toBeVisible()
      expectPasswordForm(screen)
    },
  )

  it('renders the login logo with a decorative badge on the standalone Preview page', async () => {
    preview()
    headers.mockResolvedValue(
      new Headers({ host: 'preview.findmydoc.eu', [HOLDING_VIEW_REQUEST_HEADER]: 'standalone' }),
    )
    const screen = renderPage(await LoginPage())
    const logo = screen.getByRole('img')
    expect(logo).toBeVisible()
    expect(logo.parentElement?.querySelector('[aria-hidden="true"]')).toBeVisible()
  })

  it('starts policy resolution while the anonymous staff check is pending', async () => {
    let finish!: (state: LocalPlatformStaffUserState) => void
    const pending = new Promise<LocalPlatformStaffUserState>((resolve) => {
      finish = resolve
    })
    vi.mocked(getLocalPlatformStaffUserState).mockReturnValueOnce(pending)
    const page = LoginPage()
    try {
      await vi.waitFor(() => expect(staffLoginMethods).toHaveBeenCalledOnce())
    } finally {
      finish(ready)
    }
    const screen = renderPage(await page)
    expectPasswordForm(screen)
  })
})
