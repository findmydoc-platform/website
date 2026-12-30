import React from 'react'
import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PublicErrorCopyProvider } from '@/app/(frontend)/_components/PublicErrorCopyProvider.client'
import FrontendError from '@/app/(frontend)/error'
import { CmsLanguageSwitchRoute } from '@/features/languageSwitch/CmsLanguageSwitchRoute.client'
import { LanguageSwitchRouteProvider } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import { HOLDING_VIEW_REQUEST_HEADER, PUBLIC_SITE_MODE_REQUEST_HEADER } from '@/features/temporaryLandingMode'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { copyUsage } from '@/features/uiCopy/usage/registry'
import { FRONTEND_PATH_HEADER } from '@/i18n/requestLocale'

const mocks = vi.hoisted(() => ({
  headers: vi.fn(),
  extractSupabaseUserData: vi.fn(),
  resolveHoldingMode: vi.fn(),
  pathname: '/',
  partnersLabel: null as string | null,
  renderCache: null as Map<(...args: unknown[]) => unknown, Map<string, unknown>> | null,
}))

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache:
    (read: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      const render = mocks.renderCache
      if (!render) return read(...args)
      const calls = render.get(read) ?? new Map()
      render.set(read, calls)
      const key = JSON.stringify(args)
      if (!calls.has(key)) calls.set(key, read(...args))
      return calls.get(key)
    },
}))

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({
  getPayload: async () => ({
    findGlobal: async () => ({ _status: 'published', title: 'Published' }),
    find: async ({ locale }: { locale: string }) => ({
      docs: [{ slug: 'imprint' }, ...(locale === 'de' ? [{ slug: 'privacy-policy' }] : [])],
    }),
  }),
}))

vi.mock('next/headers', () => ({ headers: mocks.headers, draftMode: async () => ({ isEnabled: false }) }))
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))
vi.mock('@/auth/utilities/jwtValidation', () => ({
  extractSupabaseUserData: mocks.extractSupabaseUserData,
}))
vi.mock('@/features/temporaryLandingMode/resolver', () => ({ resolveHoldingMode: mocks.resolveHoldingMode }))
vi.mock('@/utilities/getURL', () => ({ getServerSideURL: () => 'https://findmydoc.eu' }))
vi.mock('@/utilities/getGlobals', () => ({
  getCachedGlobal: (slug: string) => async () => {
    const links = [
      { link: { type: 'custom', url: '/posts', label: 'Blog' } },
      { link: { type: 'custom', url: '/partners/clinics', label: 'CMS partner entry' } },
      { link: { type: 'custom', url: '/cms-nav-fixture', label: 'CMS navigation fixture' } },
      { link: { type: 'custom', url: '/listing-comparison', label: 'Compare clinics' } },
    ]
    return slug === 'header' ? { navItems: links } : { aboutLinks: links }
  },
}))

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { packagedMessages } = await import('@/i18n/packagedMessages')
  return {
    getTranslations: async ({ locale, namespace }: { locale: 'de' | 'en'; namespace: 'website.chrome' }) => {
      const messages = structuredClone(packagedMessages(locale))
      messages.website.chrome.footer.legal = 'Fixture legal shortcuts'
      if (locale === 'en') {
        messages.website.languageSwitch.label = 'Fixture language menu'
        messages.website.errors.retry = 'Retry publication fixture'
      }
      if (mocks.partnersLabel) messages.website.chrome.navigation.clinicPartners = mocks.partnersLabel
      return createTranslator({ locale, namespace, messages })
    },
  }
})

async function routeWithChrome(children: React.ReactNode = <h1>Page content</h1>) {
  const { default: SiteHeader } = await import('@/app/(frontend)/@siteHeader/[...slug]/page')
  const { default: SiteFooter } = await import('@/app/(frontend)/@siteFooter/[...slug]/page')
  const requestHeaders: Headers = await mocks.headers()
  requestHeaders.set(FRONTEND_PATH_HEADER, mocks.pathname)
  mocks.renderCache = new Map()
  let chrome
  try {
    chrome = await Promise.all([SiteHeader(), SiteFooter()])
  } finally {
    mocks.renderCache = null
  }
  const [header, footer] = chrome
  return (
    <LanguageSwitchRouteProvider>
      {header}
      <main>{children}</main>
      {footer}
    </LanguageSwitchRouteProvider>
  )
}

async function renderTemplate() {
  return render(await routeWithChrome())
}

describe('platform navigation during Holding mode', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    mocks.pathname = '/'
    mocks.partnersLabel = null
    mocks.headers.mockResolvedValue(new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'holding' }))
    mocks.resolveHoldingMode.mockResolvedValue({ mode: 'holding', source: 'deployment-fallback' })
    mocks.extractSupabaseUserData.mockResolvedValue({
      supabaseUserId: 'platform-staff',
      userType: 'platform',
      userEmail: 'staff@example.com',
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it.each(['/', '/posts'])('shows the complete header and footer to a platform user on %s', async (pathname) => {
    mocks.pathname = pathname
    await renderTemplate()

    const header = screen.getByRole('banner')
    const footer = screen.getByRole('contentinfo')
    expect(within(header).getByRole('link', { name: 'Kliniken vergleichen' })).toHaveAttribute(
      'href',
      '/listing-comparison',
    )
    expect(within(footer).getByRole('link', { name: 'Kliniken vergleichen' })).toHaveAttribute(
      'href',
      '/listing-comparison',
    )
    expect(within(footer).getAllByRole('link', { name: 'Instagram' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Page content' })).toBeInTheDocument()
  })

  it('keeps the complete navigation after the proxy verified staff access without another session lookup', async () => {
    mocks.headers.mockResolvedValue(
      new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'holding', [HOLDING_VIEW_REQUEST_HEADER]: 'platform' }),
    )
    mocks.extractSupabaseUserData.mockResolvedValue(null)
    await renderTemplate()
    for (const role of ['banner', 'contentinfo']) {
      expect(within(screen.getByRole(role)).getByRole('link', { name: 'Kliniken vergleichen' })).toHaveAttribute(
        'href',
        '/listing-comparison',
      )
    }
    expect(mocks.extractSupabaseUserData).not.toHaveBeenCalled()
  })

  it('announces the shared Preview notice in German on a German Post', async () => {
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
    mocks.pathname = '/posts/gruener-tee'

    await renderTemplate()

    expect(screen.getByRole('note', { name: 'Hinweis zur Vorschau' })).toHaveAttribute('lang', 'de')
  })

  it.each([null, 'patient', 'clinic'])(
    'keeps the standalone Holding contact page for a visitor with user type %s',
    async (userType) => {
      mocks.pathname = '/contact'
      mocks.headers.mockResolvedValue(
        new Headers({
          [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'holding',
          [HOLDING_VIEW_REQUEST_HEADER]: 'standalone',
        }),
      )
      mocks.extractSupabaseUserData.mockResolvedValue(userType ? { userType } : null)

      await renderTemplate()

      expect(screen.queryByRole('banner')).not.toBeInTheDocument()
      expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Page content' })).toBeInTheDocument()
    },
  )

  it.each([null, 'patient', 'clinic'])('keeps only permitted blog navigation for user type %s', async (userType) => {
    mocks.pathname = '/posts'
    mocks.extractSupabaseUserData.mockResolvedValue(userType ? { userType } : null)

    await renderTemplate()

    const header = screen.getByRole('banner')
    const footer = screen.getByRole('contentinfo')
    expect(within(header).getByRole('link', { name: 'Blog' })).toHaveAttribute('href', '/posts')
    expect(within(footer).getByRole('link', { name: 'Blog' })).toHaveAttribute('href', '/posts')
    expect(screen.queryByRole('link', { name: 'Kliniken vergleichen' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Instagram' })).not.toBeInTheDocument()
  })

  it('links from Holding English article navigation to published legal renditions', async () => {
    mocks.pathname = '/en/posts/news'
    mocks.headers.mockResolvedValue(
      new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'holding', [FRONTEND_PATH_HEADER]: mocks.pathname }),
    )
    mocks.extractSupabaseUserData.mockResolvedValue(null)

    await renderTemplate()

    const footer = within(screen.getByRole('contentinfo'))
    expect(footer.getAllByRole('link').some((link) => link.getAttribute('href') === '/en/imprint')).toBe(true)
    for (const fallback of footer.getAllByRole('link', { name: /\(DE\)$/ })) {
      expect(fallback).toHaveAttribute('href', '/privacy-policy')
    }
  })

  it('lets a Holding visitor switch between public versions of the same Post', async () => {
    mocks.pathname = '/posts/gruener-tee'
    mocks.extractSupabaseUserData.mockResolvedValue(null)
    render(
      await routeWithChrome(
        <CmsLanguageSwitchRoute locale="de" targets={{ de: '/posts/gruener-tee', en: '/en/posts/green-tea' }} />,
      ),
    )

    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /Sprache/i }))

    expect(screen.getByRole('link', { name: 'English' })).toHaveAttribute('href', '/en/posts/green-tea')
    expect(screen.queryByRole('link', { name: 'Kliniken vergleichen' })).not.toBeInTheDocument()
  })

  it('keeps full platform navigation when Holding mode is resolved without a request marker', async () => {
    mocks.headers.mockResolvedValue(new Headers({ host: 'findmydoc.eu' }))

    await renderTemplate()

    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Kliniken vergleichen' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Kliniken vergleichen' }),
    ).toBeInTheDocument()
  })

  it.each(['/posts', '/posts/article', '/posts/page/2'])(
    'projects Holding navigation on Preview for %s',
    async (pathname) => {
      vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
      mocks.pathname = pathname
      mocks.extractSupabaseUserData.mockResolvedValue(null)
      await renderTemplate()
      expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Blog' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Kliniken vergleichen' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /open account menu/i })).not.toBeInTheDocument()
    },
  )

  it('uses one validated session for the patient account menu in full mode', async () => {
    mocks.headers.mockResolvedValue(new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full' }))
    mocks.extractSupabaseUserData.mockResolvedValue({
      userType: 'patient',
      firstName: 'Test',
      lastName: 'Patient',
      userEmail: 'patient@example.com',
    })

    await renderTemplate()

    expect(screen.getByRole('button', { name: 'Kontomenü für Test Patient öffnen' })).toBeInTheDocument()
    expect(mocks.extractSupabaseUserData).toHaveBeenCalledTimes(1)
  })

  it('keeps the account and navigation destinations in the requested English locale where available', async () => {
    mocks.pathname = '/en/login/patient'
    mocks.headers.mockResolvedValue(new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full' }))
    mocks.extractSupabaseUserData.mockResolvedValue(null)

    await renderTemplate()

    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('link', { name: 'Compare clinics' })).toHaveAttribute('href', '/en/listing-comparison')
    fireEvent.keyDown(header.getByRole('button', { name: 'Sign in, open account menu' }), { key: 'Enter' })
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getByRole('menuitem', { name: 'Patient login' })).toHaveAttribute('href', '/en/login/patient')
    expect(menu.getByRole('menuitem', { name: 'Create patient account' })).toHaveAttribute(
      'href',
      '/en/register/patient',
    )
  })

  it('uses one catalog label in both menus and exposes both placements to the editor', async () => {
    mocks.pathname = '/en/auth/password/reset'
    mocks.headers.mockResolvedValue(new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full' }))
    mocks.extractSupabaseUserData.mockResolvedValue(null)
    mocks.partnersLabel = 'Published wording for clinic partners'

    await renderTemplate()

    const header = within(screen.getByRole('banner'))
    const [partners, editorial] = header
      .getAllByRole('link')
      .filter((link) => ['/en/partners/clinics', '/cms-nav-fixture'].includes(link.getAttribute('href') ?? ''))
    expect(partners).toHaveAccessibleName(mocks.partnersLabel)
    expect(editorial).toHaveAccessibleName('CMS navigation fixture')
    fireEvent.keyDown(header.getByRole('button', { name: 'Sign in, open account menu' }), { key: 'Enter' })
    expect(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: mocks.partnersLabel }),
    ).toHaveAttribute('href', '/en/partners/clinics')
    expect(copyUsage.filter(({ key }) => key === 'website.chrome.navigation.clinicPartners')).toEqual([
      expect.objectContaining({ component: expect.objectContaining({ id: 'site-header' }), editable: true }),
      expect.objectContaining({ component: expect.objectContaining({ id: 'account-menu' }), editable: true }),
    ])
  })

  it('keeps the legal quick link inside the same fixed team preview', async () => {
    const identity = '11111111-1111-1111-1111-111111111111/' + 'a'.repeat(40)
    const root = '/ui-copy-review/' + identity
    mocks.pathname = root + '/en/auth/password/reset'
    mocks.headers.mockResolvedValue(
      new Headers({
        [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full',
        [TEAM_COPY_REVIEW_HEADER]: identity,
        'x-findmydoc-ui-copy-locale': 'en',
      }),
    )

    await renderTemplate()

    expect(
      within(screen.getByRole('navigation', { name: 'Fixture legal shortcuts' })).getByRole('link', {
        name: /imprint|legal notice/i,
      }),
    ).toHaveAttribute('href', root + '/en/imprint')
    expect(mocks.extractSupabaseUserData).not.toHaveBeenCalled()
  })

  it('opens the account links within the same fixed preview instead of leaving for live sign-in', async () => {
    const identity = '11111111-1111-1111-1111-111111111111/' + 'a'.repeat(40)
    const root = '/ui-copy-review/' + identity
    mocks.pathname = root + '/en/auth/password/reset'
    mocks.headers.mockResolvedValue(
      new Headers({
        [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full',
        [TEAM_COPY_REVIEW_HEADER]: identity,
        'x-findmydoc-ui-copy-locale': 'en',
      }),
    )

    await renderTemplate()
    const header = within(screen.getByRole('banner'))
    fireEvent.keyDown(header.getByRole('button', { name: 'Sign in, open account menu' }), { key: 'Enter' })
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getByRole('menuitem', { name: 'Patient login' })).toHaveAttribute('href', root + '/en/login/patient')
    expect(menu.getByRole('menuitem', { name: 'Create patient account' })).toHaveAttribute(
      'href',
      root + '/en/register/patient',
    )
  })

  it('uses the selected preview locale for the menu and the error boundary', async () => {
    const identity = '11111111-1111-1111-1111-111111111111/' + 'a'.repeat(40)
    mocks.pathname = '/ui-copy-review/' + identity + '/en/auth/password/reset'
    mocks.headers.mockResolvedValue(
      new Headers({
        [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full',
        [TEAM_COPY_REVIEW_HEADER]: identity,
        'x-findmydoc-ui-copy-locale': 'en',
      }),
    )
    const old = { unexpected: 'Old fixture error', retry: 'Old fixture retry' }
    render(
      <PublicErrorCopyProvider copy={{ en: old, de: old }}>
        {await routeWithChrome(<FrontendError retry={() => null} />)}
      </PublicErrorCopyProvider>,
    )

    const localeControl = within(screen.getByRole('banner')).getByRole('button', { name: 'Fixture language menu, EN' })
    expect(localeControl).toBeVisible()
    expect(screen.getByRole('button', { name: 'Retry publication fixture' }).closest('[lang]')).toHaveAttribute(
      'lang',
      'en',
    )
  })

  it('updates navigation across login and logout renders while the host stays in Holding mode', async () => {
    const view = await renderTemplate()
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Kliniken vergleichen' })).toBeInTheDocument()

    mocks.extractSupabaseUserData.mockResolvedValue(null)
    view.rerender(await routeWithChrome())
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument()

    mocks.extractSupabaseUserData.mockResolvedValue({ userType: 'platform' })
    view.rerender(await routeWithChrome())
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Kliniken vergleichen' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Kliniken vergleichen' }),
    ).toBeInTheDocument()
  })
})
