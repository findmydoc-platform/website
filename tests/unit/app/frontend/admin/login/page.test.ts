import React, { createElement, Fragment } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLDING_VIEW_REQUEST_HEADER } from '@/features/temporaryLandingMode'
import type { PlatformStaff } from '@/payload-types'
import { workspaceProvider } from '../../../../../fixtures/workspaceSignIn'

type StaffUserOverrides = Partial<PlatformStaff>
const jsxRuntime = { createElement, Fragment }
;(globalThis as unknown as { React: typeof jsxRuntime }).React = jsxRuntime

vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
}))

const mockHeaders = vi.hoisted(() => ({
  headers: vi.fn(),
}))

vi.mock('next/headers', () => ({
  headers: mockHeaders.headers,
}))

vi.mock('@payload-config', () => ({
  default: {},
}))

const payloadLoggerMock = vi.hoisted(() => ({
  debug: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
  info: vi.fn(),
  level: 'info',
  trace: vi.fn(),
  warn: vi.fn(),
}))

vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return {
    ...actual,
    getPayload: vi.fn().mockResolvedValue({ logger: payloadLoggerMock } as unknown),
  }
})

vi.mock('@/auth/utilities/firstAdminCheck', () => ({
  getLocalPlatformStaffUserState: vi.fn(),
}))

vi.mock('@/auth/utilities/jwtValidation', () => ({
  extractSupabaseUserData: vi.fn(),
}))

vi.mock('@/auth/utilities/userLookup', () => ({
  findUserBySupabaseId: vi.fn().mockResolvedValue(null),
}))

describe('Admin LoginPage', () => {
  const originalEnv = process.env

  type LoginPageElement = React.ReactElement<{
    className: string
    children: React.ReactNode
  }>
  type LoginRootElement = React.ReactElement<{
    children: React.ReactNode
    redirectPath: string
    userTypes: string
  }>
  type LogoElement = React.ReactElement<{ className?: string; showPreviewBadge?: boolean }>

  const makeStaffUser = (overrides: StaffUserOverrides): PlatformStaff =>
    ({
      id: overrides.id ?? 1,
      collection: 'platformStaff',
      email: overrides.email ?? 'staff@example.com',
      firstName: overrides.firstName ?? 'Staff',
      lastName: overrides.lastName ?? 'User',
      role: overrides.role ?? 'support',
      stableId: overrides.stableId ?? 'platform-staff-1',
      createdAt: overrides.createdAt ?? '2023-01-01T00:00:00.000Z',
      updatedAt: overrides.updatedAt ?? '2023-01-01T00:00:00.000Z',
      supabaseUserId: overrides.supabaseUserId,
      profileImage: overrides.profileImage,
    }) as PlatformStaff

  const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null

  const isLoginRootElement = (value: React.ReactNode): value is LoginRootElement => {
    if (!React.isValidElement(value)) return false
    if (!isObjectRecord(value.props)) return false
    return typeof value.props.redirectPath === 'string' && value.props.userTypes === 'platform'
  }

  const isLogoElement = (value: React.ReactNode): value is LogoElement => {
    if (!React.isValidElement(value)) return false
    if (!isObjectRecord(value.props)) return false
    return typeof value.props.className === 'string' && value.props.className.includes('h-16')
  }

  const getLoginRootElement = (pageElement: LoginPageElement): LoginRootElement => {
    const pageChildren = React.Children.toArray(pageElement.props.children)
    const loginRoot = pageChildren.find(isLoginRootElement)

    if (!loginRoot) {
      throw new Error('Expected LoginForm.Root element in LoginPage output.')
    }

    return loginRoot
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockHeaders.headers.mockResolvedValue(new Headers())
    process.env = {
      ...originalEnv,
      DEPLOYMENT_ENVIRONMENT: undefined,
      VERCEL_ENV: undefined,
      NODE_ENV: 'test',
    }
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    process.env = originalEnv
    vi.resetModules()
  })

  const getPageModule = async () => {
    const pageModule = await import('@/app/(frontend)/admin/login/page')
    return pageModule.default
  }

  it.each([
    ['development', 'localhost:3000', true],
    ['preview', 'preview.findmydoc.eu', true],
    ['preview', 'branch.vercel.app', false],
  ] as const)(
    'keeps the password form and offers Google only at the configured %s host %s',
    async (target, host, enabled) => {
      const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
      const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
      vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({ status: 'no_platform_staff' })
      vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
      mockHeaders.headers.mockResolvedValue(new Headers({ host }))
      const provider = await workspaceProvider('offline', 'staff@findmydoc.eu', target)
      provider.install()
      const LoginPage = await getPageModule()
      const { WorkspaceSignIn } = await import('@/app/(frontend)/admin/login/WorkspaceSignIn')
      const form = await import('@/components/organisms/Auth/LoginForm')
      const root = getLoginRootElement((await LoginPage()) as LoginPageElement)
      const components = (children: React.ReactNode) =>
        React.Children.toArray(children).filter((child): child is React.ReactElement<{ children: React.ReactNode }> =>
          React.isValidElement(child),
        )
      const children = components(root.props.children)
      const google = children.find((child) => child.type === WorkspaceSignIn)
      expect(Boolean(google)).toBe(enabled)
      const password = (google ? components(google.props.children) : children).find((child) => child.type === form.Form)
      expect(components(password?.props.children).map((child) => child.type)).toEqual([
        form.EmailField,
        form.PasswordField,
        form.SubmitButton,
      ])
    },
  )

  it.each([
    ['auth_callback_failed', 'warning'],
    ['untrusted', undefined],
  ])('only shows a safe warning for a recognized callback outcome (%s)', async (message, variant) => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({ status: 'no_platform_staff' })
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    const LoginPage = await getPageModule()
    const result = await LoginPage({ searchParams: Promise.resolve({ message }) })
    const root = getLoginRootElement(result as LoginPageElement)
    const children = React.Children.toArray(root.props.children) as React.ReactElement<{
      message?: string
      variant?: string
    }>[]
    const status = children[1]?.props
    expect(status?.variant).toBe(variant)
    if (variant) expect(status?.message).toBeTruthy()
    expect(status?.message).not.toBe(message)
  })

  it('keeps login visible and logs a warning when no local platform staff exists', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    process.env.DEPLOYMENT_ENVIRONMENT = 'development'
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({ status: 'no_platform_staff' })

    const result = await LoginPage()
    const pageElement = result as LoginPageElement
    const rootElement = getLoginRootElement(pageElement)
    const rootChildren = React.Children.toArray(rootElement.props.children) as React.ReactElement<{
      message?: string
      variant?: string
    }>[]
    const statusElement = rootChildren[1]

    expect(redirect).not.toHaveBeenCalled()
    expect(statusElement?.props.message).toBeUndefined()
    expect(statusElement?.props.variant).toBeUndefined()
    expect(payloadLoggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'admin-login',
        event: 'auth.admin_login.no_platform_staff',
        scope: 'auth.admin_login',
      }),
      'No platform staff account exists',
    )
  })

  it('keeps the login form available in test runtime when payload admins are absent', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({ status: 'no_platform_staff' })

    const result = await LoginPage({})
    const rootElement = getLoginRootElement(result as LoginPageElement)

    expect(redirect).not.toHaveBeenCalled()
    expect(rootElement.props).toMatchObject({ redirectPath: '/admin', userTypes: 'platform' })
  })

  it('logs a distinct warning when platform staff exists without an admin role', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      hasPlatformAdmin: false,
      status: 'has_platform_staff',
    })

    const result = await LoginPage()

    expect(redirect).not.toHaveBeenCalled()
    expect(result).toBeTruthy()
    expect(payloadLoggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'admin-login',
        event: 'auth.admin_login.no_platform_admins',
        scope: 'auth.admin_login',
      }),
      'Platform staff accounts exist, but no platform admin role exists',
    )
    expect(payloadLoggerMock.warn).not.toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'auth.admin_login.no_platform_staff',
      }),
      expect.any(String),
    )
  })

  it('logs a distinct warning when preview has no login-capable platform staff', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      hasPlatformAdmin: true,
      status: 'no_login_capable_platform_staff',
    })

    const result = await LoginPage()

    expect(redirect).not.toHaveBeenCalled()
    expect(result).toBeTruthy()
    expect(payloadLoggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'admin-login',
        event: 'auth.admin_login.no_login_capable_platform_staff',
        hasPlatformAdmin: true,
        scope: 'auth.admin_login',
      }),
      'No login-capable platform staff account exists',
    )
    expect(payloadLoggerMock.warn).not.toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'auth.admin_login.no_platform_staff',
      }),
      expect.any(String),
    )
  })

  it('logs a distinct warning when the local admin check fails', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      reason: 'payload_check_failed',
      status: 'check_failed',
    })

    const result = await LoginPage()

    expect(redirect).not.toHaveBeenCalled()
    expect(result).toBeTruthy()
    expect(payloadLoggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'admin-login',
        event: 'auth.admin_login.platform_admin_check_failed',
        reason: 'payload_check_failed',
        scope: 'auth.admin_login',
      }),
      'Failed to determine whether platform staff accounts exist',
    )
    expect(payloadLoggerMock.warn).not.toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'auth.admin_login.no_platform_staff',
      }),
      expect.any(String),
    )
  })

  it('redirects to admin when a platform session is active', async () => {
    process.env.DEPLOYMENT_ENVIRONMENT = 'development'

    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(findUserBySupabaseId).mockResolvedValue(
      makeStaffUser({
        id: 2,
        email: 'platform@findmydoc.eu',
      }),
    )
    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      supabaseUserId: 'user-2',
      userEmail: 'platform@findmydoc.eu',
      userType: 'platform',
      firstName: 'Platform',
      lastName: 'User',
    })

    await LoginPage({})

    expect(findUserBySupabaseId).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ supabaseUserId: 'user-2', userType: 'platform' }),
    )
    expect(redirect).toHaveBeenCalledWith('/admin')
  })

  it('does not redirect platform sessions outside the findmydoc.eu email domain', async () => {
    process.env.DEPLOYMENT_ENVIRONMENT = 'development'

    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      supabaseUserId: 'user-external',
      userEmail: 'platform@example.com',
      userType: 'platform',
      firstName: 'Platform',
      lastName: 'External',
    })

    const result = await LoginPage({})
    const pageElement = result as LoginPageElement
    const rootElement = getLoginRootElement(pageElement)
    const rootChildren = React.Children.toArray(rootElement.props.children) as React.ReactElement<{
      message?: string
    }>[]
    const statusElement = rootChildren[1]

    expect(findUserBySupabaseId).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
    expect(statusElement?.props.message).toMatch(/\S/)
    expect(payloadLoggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'auth.admin_login.platform_user.invalid_email_domain',
        supabaseUserIdHash: expect.any(String),
        userEmailHash: expect.any(String),
      }),
      'Platform Supabase user email is outside the allowed domain',
    )
  })

  it('redirects preview platform sessions only when the Supabase ID maps to a Payload user', async () => {
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    process.env.DEPLOYMENT_ENVIRONMENT = 'preview'
    vi.mocked(findUserBySupabaseId).mockResolvedValue(
      makeStaffUser({
        id: 22,
        email: 'platform@findmydoc.eu',
        supabaseUserId: 'user-22',
      }),
    )
    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      supabaseUserId: 'user-22',
      userEmail: 'platform@findmydoc.eu',
      userType: 'platform',
      firstName: 'Platform',
      lastName: 'Recovered',
    })

    await LoginPage({})

    expect(findUserBySupabaseId).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ supabaseUserId: 'user-22', userType: 'platform' }),
    )
    expect(redirect).toHaveBeenCalledWith('/admin')
  })

  it('does not redirect when a patient session is active', async () => {
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      supabaseUserId: 'patient-1',
      userEmail: 'patient@example.com',
      userType: 'patient',
      firstName: 'Patient',
      lastName: 'User',
    })

    const result = await LoginPage({})

    expect(redirect).not.toHaveBeenCalled()
    expect(result).toBeTruthy()
  })

  it('shows provisioning warning in non-preview runtime when payload account is missing', async () => {
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(findUserBySupabaseId).mockResolvedValue(null)
    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      supabaseUserId: 'user-2',
      userEmail: 'platform@findmydoc.eu',
      userType: 'platform',
      firstName: 'Platform',
      lastName: 'User',
    })

    const result = await LoginPage({})
    const pageElement = result as LoginPageElement
    const rootElement = getLoginRootElement(pageElement)
    const rootChildren = React.Children.toArray(rootElement.props.children) as React.ReactElement<{
      message?: string
    }>[]
    const statusElement = rootChildren[1]

    expect(redirect).not.toHaveBeenCalled()
    expect(statusElement?.props.message).toMatch(/\S/)
  })

  it('does not redirect platform sessions without cms account in preview runtime', async () => {
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { findUserBySupabaseId } = await import('@/auth/utilities/userLookup')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    process.env.DEPLOYMENT_ENVIRONMENT = 'preview'
    vi.mocked(findUserBySupabaseId).mockResolvedValue(null)
    vi.mocked(extractSupabaseUserData).mockResolvedValue({
      supabaseUserId: 'user-2',
      userEmail: 'platform@findmydoc.eu',
      userType: 'platform',
      firstName: 'Platform',
      lastName: 'User',
    })

    const result = await LoginPage()
    const pageElement = result as LoginPageElement
    const rootElement = getLoginRootElement(pageElement)
    const rootChildren = React.Children.toArray(rootElement.props.children) as React.ReactElement<{
      message?: string
    }>[]
    const statusElement = rootChildren[1]

    expect(redirect).not.toHaveBeenCalled()
    expect(statusElement?.props.message).toMatch(/\S/)
  })

  it('renders the login form when no session is active', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const { redirect } = await import('next/navigation')
    const LoginPage = await getPageModule()

    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      hasPlatformAdmin: true,
      status: 'has_platform_staff',
    })
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)

    const result = await LoginPage({})
    const rootElement = getLoginRootElement(result as LoginPageElement)

    expect(redirect).not.toHaveBeenCalled()
    expect(rootElement.props).toMatchObject({ redirectPath: '/admin', userTypes: 'platform' })
  })

  it('passes a safe internal next path to the login form', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const LoginPage = await getPageModule()

    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      hasPlatformAdmin: true,
      status: 'has_platform_staff',
    })
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)

    const result = await LoginPage({
      searchParams: Promise.resolve({
        next: '/posts/example',
      }),
    })

    const pageElement = result as LoginPageElement
    const rootElement = getLoginRootElement(pageElement)
    expect(rootElement.props.redirectPath).toBe('/posts/example')
  })

  it('falls back to /admin when next param is unsafe', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const LoginPage = await getPageModule()

    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      hasPlatformAdmin: true,
      status: 'has_platform_staff',
    })
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)

    const result = await LoginPage({
      searchParams: Promise.resolve({
        next: 'https://evil.example.com',
      }),
    })

    const pageElement = result as LoginPageElement
    const rootElement = getLoginRootElement(pageElement)
    expect(rootElement.props.redirectPath).toBe('/admin')
  })

  it('renders preview badge on login logo in preview environment', async () => {
    const { getLocalPlatformStaffUserState } = await import('@/auth/utilities/firstAdminCheck')
    const { extractSupabaseUserData } = await import('@/auth/utilities/jwtValidation')
    const LoginPage = await getPageModule()

    process.env.DEPLOYMENT_ENVIRONMENT = 'preview'
    vi.mocked(getLocalPlatformStaffUserState).mockResolvedValue({
      hasPlatformAdmin: true,
      status: 'has_platform_staff',
    })
    vi.mocked(extractSupabaseUserData).mockResolvedValue(null)

    mockHeaders.headers.mockResolvedValue(new Headers({ [HOLDING_VIEW_REQUEST_HEADER]: 'standalone' }))
    const result = await LoginPage()
    const pageElement = result as LoginPageElement
    const pageChildren = React.Children.toArray(pageElement.props.children)
    const logoElement = pageChildren.find(isLogoElement)

    expect(logoElement).toBeTruthy()
    expect(logoElement?.props.showPreviewBadge).toBe(true)
  })
})
