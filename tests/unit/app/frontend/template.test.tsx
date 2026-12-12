import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PUBLIC_SITE_MODE_REQUEST_HEADER } from '@/features/temporaryLandingMode'

const mocks = vi.hoisted(() => ({
  headersMock: vi.fn(),
  getCachedGlobalMock: vi.fn(),
  getServerSideURLMock: vi.fn(() => 'https://findmydoc.eu'),
  headerComponent: vi.fn(() => null),
  footerComponent: vi.fn(() => null),
  previewDataNoticeComponent: vi.fn(() => null),
  extractSupabaseUserDataMock: vi.fn(),
  resolveHoldingModeMock: vi.fn(),
}))

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({
  getPayload: async () => ({
    find: async () => ({ docs: [] }),
    findGlobal: async () => ({}),
  }),
}))

vi.mock('next/headers', () => ({
  headers: mocks.headersMock,
}))

vi.mock('@/utilities/getURL', () => ({
  getServerSideURL: mocks.getServerSideURLMock,
}))

vi.mock('@/utilities/getGlobals', () => ({
  getCachedGlobal: mocks.getCachedGlobalMock,
}))

vi.mock('@/auth/utilities/jwtValidation', () => ({
  extractSupabaseUserData: mocks.extractSupabaseUserDataMock,
}))

vi.mock('@/features/temporaryLandingMode/resolver', () => ({
  resolveHoldingMode: mocks.resolveHoldingModeMock,
}))

vi.mock('@/components/templates/Header/Component', () => ({
  Header: mocks.headerComponent,
}))

vi.mock('@/components/templates/Footer/Component', () => ({
  Footer: mocks.footerComponent,
}))

vi.mock('@/components/templates/PreviewDataNotice/Component', () => ({
  PreviewDataNotice: mocks.previewDataNoticeComponent,
}))

vi.mock('@/components/templates/Header/PublicAccountMenu', () => ({
  PublicAccountMenu: vi.fn(() => null),
}))

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { packagedMessages } = await import('@/i18n/packagedMessages')
  return {
    getTranslations: async ({ locale, namespace }: { locale: 'de' | 'en'; namespace: 'website.chrome' }) =>
      createTranslator({ locale, namespace, messages: packagedMessages(locale) }),
  }
})

describe('public chrome route slots', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.headersMock.mockResolvedValue(new Headers())
    mocks.getCachedGlobalMock.mockImplementation((slug: string) => async () => {
      if (slug === 'header') {
        return { navItems: [{ link: { type: 'custom', url: '/posts', label: 'Blog' } }] }
      }

      return {
        navGroups: [
          { label: 'Legal', items: [{ link: { type: 'custom', url: '/privacy-policy', label: 'Privacy' } }] },
        ],
      }
    })
    mocks.extractSupabaseUserDataMock.mockResolvedValue(null)
    mocks.resolveHoldingModeMock.mockResolvedValue({ mode: 'full', source: 'posthog' })
  })

  it('renders holding chrome for the effective mode on each route render', async () => {
    mocks.headersMock.mockResolvedValue(new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'holding' }))

    const { SiteHeader, SiteFooter } = await import('@/app/(frontend)/_components/PublicChrome')
    const [headerResult, footerResult] = await Promise.all([SiteHeader(), SiteFooter()])
    const header = headerResult.props.children[1].props.children
    const footer = footerResult?.props.children.props.children

    expect(header.type).toBe(mocks.headerComponent)
    expect(header.props.rightActions).toBeNull()
    expect(footer.type).toBe(mocks.footerComponent)
    expect(footer.props.holdingMode).toBe(true)
  })

  it('restores full chrome when the next route render carries full mode', async () => {
    mocks.headersMock.mockResolvedValue(new Headers({ [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full' }))

    const { SiteHeader, SiteFooter } = await import('@/app/(frontend)/_components/PublicChrome')
    const [headerResult, footerResult] = await Promise.all([SiteHeader(), SiteFooter()])
    const header = headerResult.props.children[1].props.children
    const footer = footerResult?.props.children.props.children

    expect(header.type).toBe(mocks.headerComponent)
    expect(header.props.rightActions).not.toBeNull()
    expect(footer.props.holdingMode).toBe(false)
  })

  it('resolves Holding mode when the request marker is unavailable', async () => {
    mocks.headersMock.mockResolvedValue(new Headers({ host: 'findmydoc.eu' }))
    mocks.resolveHoldingModeMock.mockResolvedValue({ mode: 'holding', source: 'deployment-fallback' })

    const { SiteHeader, SiteFooter } = await import('@/app/(frontend)/_components/PublicChrome')
    const [headerResult, footerResult] = await Promise.all([SiteHeader(), SiteFooter()])
    const header = headerResult.props.children[1].props.children
    const footer = footerResult?.props.children.props.children

    expect(mocks.resolveHoldingModeMock).toHaveBeenCalledWith(new URL('http://findmydoc.eu'))
    expect(header.props.rightActions).toBeNull()
    expect(footer.props.holdingMode).toBe(true)
  })
})
