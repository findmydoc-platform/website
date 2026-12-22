import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server'

import { HOLDING_VIEW_REQUEST_HEADER, TEMPORARY_LANDING_MODE_REQUEST_HEADER } from '@/features/temporaryLandingMode'
import { FRONTEND_PATH_HEADER } from '@/i18n/requestLocale'
import type { Page } from '@/payload-types'

import { buildRichText } from '../../../fixtures/richText'
import { cloneBaselineLandingPages } from '../../helpers/landingPagesBaseline'

const mocks = vi.hoisted(() => ({
  captureCmsForm: vi.fn<(form: ReactElement) => void>(),
  submitCmsForm: vi.fn(),
  routerPush: vi.fn(),
  headersMock: vi.fn(),
  draftModeMock: vi.fn(),
  getPayloadMock: vi.fn(),
  payloadFindMock: vi.fn(),
  payloadFindGlobalMock: vi.fn(),
  getCachedLatestPostsMock: vi.fn(),
  getCachedLandingPostTeasersMock: vi.fn(),
  getLandingMedicalSpecialtyCategoriesMock: vi.fn(),
  normalizePostMock: vi.fn((post: unknown) => post),
  temporaryLandingPageComponent: vi.fn(() => null),
  copyRevision: 'one',
}))

vi.mock('gsap/ScrollTrigger', () => ({
  ScrollTrigger: {
    create: () => ({ progress: 0, kill() {} }),
    refresh() {},
  },
}))

vi.mock('next-intl/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-intl/server')>()),
  getTranslations: async ({ locale, namespace }: { locale: 'de' | 'en'; namespace: 'blog' | 'website.home' }) => {
    const { default: messages } =
      locale === 'de'
        ? await import('@findmydoc-platform/ui-copy/de.json')
        : await import('@findmydoc-platform/ui-copy/en.json')
    const { createTranslator } = await import('next-intl')
    return createTranslator({
      locale,
      namespace,
      messages: {
        ...messages,
        blog: { ...messages.blog, author: { editorial: 'Test editorial byline ' + locale + ' ' + mocks.copyRevision } },
      },
    })
  },
}))

vi.mock('next/headers', () => ({
  headers: mocks.headersMock,
  cookies: vi.fn(async () => new Map()),
  draftMode: mocks.draftModeMock,
}))

vi.mock('@/app/(frontend)/AdminBarClientAdapter.client', () => ({ AdminBarClientAdapter: () => null }))
vi.mock('@/app/(frontend)/_components/SupabaseAuthHashUrlScrubber.client', () => ({
  SupabaseAuthHashUrlScrubber: () => null,
}))
vi.mock('@/app/(frontend)/_data/cookieConsent', () => ({
  getCookieConsentConfigs: async () => ({ de: null, en: null }),
}))
vi.mock('@/features/cookieConsent/CookieConsentClientAdapter.client', () => ({
  CookieConsentClientAdapter: () => null,
}))
vi.mock('@vercel/toolbar/next', () => ({ VercelToolbar: () => null }))

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: mocks.routerPush }),
}))
vi.mock('@payload-config', () => ({
  default: {},
}))

vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return {
    ...actual,
    getPayload: mocks.getPayloadMock,
  }
})

vi.mock('@/utilities/landing/medicalSpecialtyCategories', () => ({
  getLandingMedicalSpecialtyCategories: mocks.getLandingMedicalSpecialtyCategoriesMock,
}))

vi.mock('@/features/aiImageDisclosure/loadAiImageDisclosureSettings', () => ({
  loadAiImageDisclosureSettings: async () => ({}),
}))

vi.mock('@/utilities/blog/normalizePost', () => ({
  normalizePost: mocks.normalizePostMock,
}))

vi.mock('@/utilities/content/serverData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utilities/content/serverData')>()),
  getCachedLatestPosts: mocks.getCachedLatestPostsMock,
  getCachedLandingPostTeasers: mocks.getCachedLandingPostTeasersMock,
}))

vi.mock('@/utilities/getRedirects', () => ({ getCachedRedirects: () => async () => [] }))

vi.mock('@/utilities/submitForm', () => ({ submitFormData: mocks.submitCmsForm }))

vi.mock('@/blocks/Form/Component', async (importOriginal) => {
  const { FormBlock } = await importOriginal<typeof import('@/blocks/Form/Component')>()
  return {
    FormBlock: (props: Parameters<typeof FormBlock>[0]) => {
      const form = createElement(FormBlock, props)
      mocks.captureCmsForm(form)
      return form
    },
  }
})

vi.mock('@/utilities/media/resolveMediaImage', () => ({
  resolveMediaImage: (_media: unknown, options: { fallbackAlt?: string }) => ({
    src: '/seeded-landing-media.jpg',
    alt: options.fallbackAlt ?? '',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    quality: 75,
  }),
}))

vi.mock('@/features/contactRequests/LocalizedPublicContactSection', () => ({
  LocalizedPublicContactSection: () => null,
}))

vi.mock('@/features/contactRequests/FormBridgeTemporaryLandingPageAdapter', () => ({
  FormBridgeTemporaryLandingPageAdapter: mocks.temporaryLandingPageComponent,
}))

describe('frontend home page route', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.copyRevision = 'one'
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )

    mocks.headersMock.mockResolvedValue(new Headers())
    mocks.draftModeMock.mockResolvedValue({ isEnabled: false })
    mocks.payloadFindMock.mockResolvedValue({ docs: [] })
    mocks.payloadFindGlobalMock.mockResolvedValue(cloneBaselineLandingPages())
    mocks.getCachedLatestPostsMock.mockResolvedValue([])
    mocks.getCachedLandingPostTeasersMock.mockResolvedValue([])
    mocks.getLandingMedicalSpecialtyCategoriesMock.mockResolvedValue({
      categories: [],
      items: [],
      featuredIds: [],
    })

    mocks.getPayloadMock.mockResolvedValue({
      find: mocks.payloadFindMock,
      findGlobal: mocks.payloadFindGlobalMock,
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('renders the standalone Production Holding document without blocking robots or Googlebot metadata', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://findmydoc.eu')
    mocks.headersMock.mockResolvedValue(
      new Headers({
        [HOLDING_VIEW_REQUEST_HEADER]: 'standalone',
        [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: '1',
      }),
    )
    const layoutModule = await import('@/app/(frontend)/layout')
    const document = renderToStaticMarkup(await layoutModule.default({ children: null }))

    expect(document).not.toMatch(/<meta[^>]+name="(?:robots|googlebot)"/)
    expect(layoutModule.metadata.robots).toBeUndefined()
    const structuredData = Array.from(
      document.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g),
      ([, json]) => JSON.parse(json ?? 'null'),
    )
    expect(structuredData).toEqual([
      {
        '@context': 'https://schema.org',
        '@id': 'https://findmydoc.eu/#organization',
        '@type': 'Organization',
        name: 'findmydoc',
        url: 'https://findmydoc.eu/',
      },
      {
        '@context': 'https://schema.org',
        '@id': 'https://findmydoc.eu/#website',
        '@type': 'WebSite',
        description: expect.any(String),
        name: 'findmydoc',
        publisher: { '@id': 'https://findmydoc.eu/#organization' },
        url: 'https://findmydoc.eu/',
      },
    ])
  })

  it('returns temporary landing page when landing request header is set', async () => {
    mocks.headersMock.mockResolvedValue(new Headers({ [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: '1' }))

    const pageModule = await import('@/app/(frontend)/page')
    const result = await pageModule.default({})

    expect(mocks.payloadFindGlobalMock).not.toHaveBeenCalled()
    expect(mocks.getCachedLatestPostsMock).toHaveBeenCalledWith(3, { locale: 'de', fallbackLocale: 'en' })
    expect(result.type).toBe(mocks.temporaryLandingPageComponent)
    expect(result.props.locale).toBe('de')
    expect(result.props.languageOptions).toEqual([
      { value: 'en', label: 'EN', href: '/en' },
      { value: 'de', label: 'DE', href: '/' },
      { value: 'tr', label: 'TR', href: '/tr' },
    ])
    expect(result.props.contentLocale).toEqual({ locale: 'de', fallbackLocale: 'en' })
    expect(result.props.posts).toEqual([])
  })

  it.each([
    [
      'Preview Holding',
      'preview',
      { [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: '1', [HOLDING_VIEW_REQUEST_HEADER]: 'standalone' },
    ],
    ['Preview Full', 'preview', {}],
    [
      'an excluded Production Holding page',
      'production',
      { [HOLDING_VIEW_REQUEST_HEADER]: 'standalone', 'x-search-indexing': 'noindex' },
    ],
  ] as const)('keeps robots and Googlebot blocked for %s', async (_description, runtime, requestHeaders) => {
    vi.stubEnv('VERCEL_ENV', runtime)
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', runtime)
    mocks.headersMock.mockResolvedValue(new Headers(requestHeaders))
    const layoutModule = await import('@/app/(frontend)/layout')
    const document = renderToStaticMarkup(await layoutModule.default({ children: null }))

    expect(document).toContain('<meta content="noindex, nofollow, noarchive" name="robots"/>')
    expect(document).toContain('<meta content="noindex, nofollow, noarchive, noimageindex" name="googlebot"/>')
    expect(document).not.toContain('type="application/ld+json"')
    if (runtime === 'preview') {
      expect(layoutModule.metadata.robots).toMatchObject({ index: false, googleBot: { index: false } })
    }
  })

  it.each([
    ['/', 'de'],
    ['/en', 'en'],
    ['/tr', 'tr'],
  ])('renders the Holding language from %s with its own canonical URL', async (path, lang) => {
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://findmydoc.eu')
    mocks.headersMock.mockResolvedValue(
      new Headers({
        [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: '1',
        [HOLDING_VIEW_REQUEST_HEADER]: 'standalone',
        [FRONTEND_PATH_HEADER]: path,
      }),
    )
    const searchParams = Promise.resolve({ lang: lang === 'tr' ? 'en' : 'tr', utm_source: 'test' })
    const args = { params: Promise.resolve({ slug: [path.slice(1)] }), searchParams }
    const metadata =
      path === '/'
        ? await (await import('@/app/(frontend)/page')).generateMetadata()
        : await (await import('@/app/(frontend)/(pages)/[...slug]/page')).generateMetadata(args)
    const result =
      path === '/'
        ? await (await import('@/app/(frontend)/page')).default({ searchParams })
        : await (await import('@/app/(frontend)/(pages)/[...slug]/page')).default(args)
    const layout = await import('@/app/(frontend)/layout')
    const html = renderToStaticMarkup(await layout.default({ children: null }))

    expect(html).toContain(`<html lang="${lang}"`)
    expect(result.props.locale).toBe(lang)
    expect(metadata.alternates?.canonical).toBe(`https://findmydoc.eu${path}`)
    expect(metadata.alternates?.languages).toEqual(
      lang === 'tr'
        ? undefined
        : {
            de: 'https://findmydoc.eu/',
            en: 'https://findmydoc.eu/en',
            'x-default': 'https://findmydoc.eu/',
          },
    )
    expect(metadata.robots).toBeUndefined()
  })

  it('passes resolved locale and language options to temporary landing page', async () => {
    mocks.headersMock.mockResolvedValue(new Headers({ [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: '1' }))

    const pageModule = await import('@/app/(frontend)/page')
    const result = await pageModule.default({
      searchParams: Promise.resolve({
        foo: 'bar',
        lang: 'de',
      }),
    })

    expect(result.type).toBe(mocks.temporaryLandingPageComponent)
    expect(result.props.locale).toBe('de')
    expect(mocks.getCachedLatestPostsMock).toHaveBeenCalledWith(3, {
      locale: 'de',
      fallbackLocale: 'en',
    })
    expect(result.props.contentLocale).toEqual({ locale: 'de', fallbackLocale: 'en' })
    expect(result.props.languageOptions).toEqual([
      { value: 'en', label: 'EN', href: '/en?foo=bar' },
      { value: 'de', label: 'DE', href: '/?foo=bar' },
      { value: 'tr', label: 'TR', href: '/tr?foo=bar' },
    ])
  })

  it('uses the selected locale for Holding titles and descriptions', async () => {
    mocks.headersMock.mockResolvedValue(new Headers({ [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: '1' }))
    const contentModule = await import('@/features/temporaryLandingMode')
    const getContent = contentModule.getTemporaryLandingPageContent
    const getContentMock = vi.spyOn(contentModule, 'getTemporaryLandingPageContent').mockImplementation((lang) => {
      const content = getContent(lang)
      return {
        ...content,
        searchSnapshot: {
          ...content.searchSnapshot,
          metaTitle: `findmydoc | holding-${lang}-title`,
          metaDescription: `holding-${lang}-description`,
        },
      }
    })
    const pageModule = await import('@/app/(frontend)/page')

    const metadata = await pageModule.generateMetadata()

    expect(getContentMock).toHaveBeenCalledWith('de')
    expect(metadata).toMatchObject({
      title: 'findmydoc | holding-de-title',
      description: 'holding-de-description',
    })
  })

  it('renders the German homepage from the German CMS fields with a German comparison link', async () => {
    const global = cloneBaselineLandingPages()
    global.home.hero.title = 'German CMS hero fixture'
    mocks.payloadFindGlobalMock.mockImplementation(({ locale }) => (locale === 'de' ? global : null))
    const pageModule = await import('@/app/(frontend)/page')

    const markup = renderToStaticMarkup(await pageModule.default({}))
    expect(markup).toMatch(/<article[^>]+lang="de"/)
    expect(markup).toMatch(/<h1[^>]*>German CMS hero fixture<\/h1>/)
    expect(markup).toMatch(/href="\/listing-comparison"/)
  })

  it('renders published English home blocks and keeps their supported links in the copy preview', async () => {
    const published = 'Published English home fixture'
    const draft = 'Unpublished English home fixture'
    mocks.payloadFindGlobalMock.mockResolvedValue(cloneBaselineLandingPages('en'))
    mocks.payloadFindMock.mockImplementation((request: { collection: string; locale: string; draft?: boolean }) => {
      if (request.collection !== 'pages' || request.locale !== 'en') return { docs: [] }
      const content = buildRichText(request.draft ? draft : published)
      const layout: Page['layout'] = [
        { blockType: 'content', columns: [] },
        {
          blockType: 'content',
          columns: [
            {
              size: 'full',
              richText: {
                ...content,
                root: {
                  ...content.root,
                  children: [
                    ...content.root.children,
                    {
                      type: 'paragraph',
                      version: 1,
                      children: [
                        {
                          type: 'link',
                          version: 3,
                          fields: { linkType: 'custom', url: '/en/imprint?source=home#proof' },
                          children: [{ type: 'text', text: 'Read the fixture legal notice' }],
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
        },
      ]
      return { docs: [{ id: 1, title: 'English home', slug: 'home', layout }] }
    })
    const portal = await import('@/app/(frontend)/(pages)/[...slug]/page')
    const { renderInformationalCopyPreview } = await import('@/app/(frontend)/_data/informationalCopyPreview')
    const portalPage = await portal.default({
      params: Promise.resolve({ slug: ['en'] }),
      searchParams: Promise.resolve({}),
    })

    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })
    const personal = await renderInformationalCopyPreview(
      { kind: 'informational-page', page: 'home', locale: 'en' },
      '/ui-copy-preview/home-example',
    )
    const review = await renderInformationalCopyPreview(
      { kind: 'informational-page', page: 'home', locale: 'en' },
      '/ui-copy-review/home-example/fixed',
    )

    for (const [page, root] of [
      [portalPage, ''],
      [personal, '/ui-copy-preview/home-example'],
      [review, '/ui-copy-review/home-example/fixed'],
    ] as const) {
      const html = await new Response(await renderToReadableStream(page)).text()
      expect(html).toContain(published)
      expect(html).not.toContain(draft)
      expect(html).toContain(`href="${root}/en/imprint?source=home#proof"`)
    }
  })

  it.each([
    { slug: 'home', path: ['en'] },
    { slug: 'imprint', path: ['en', 'imprint'] },
  ] as const)(
    'posts the published $slug form in the portal and shows feedback without posting or redirecting in the preview',
    async ({ slug, path }) => {
      const submitLabel = 'Send the fixture form'
      const redirect = '/en/imprint?submitted=1'
      const layout: Page['layout'] = [
        {
          blockType: 'formBlock',
          form: {
            id: 21,
            title: 'Published form fixture',
            createdAt: '2026-01-01',
            updatedAt: '2026-01-01',
            fields: [],
            submitButtonLabel: submitLabel,
            confirmationType: 'redirect',
            redirect: { url: redirect },
          },
        },
      ]
      mocks.payloadFindGlobalMock.mockResolvedValue(cloneBaselineLandingPages('en'))
      mocks.payloadFindMock.mockImplementation(async ({ collection }) => ({
        docs: collection === 'pages' ? [{ id: 1, slug, layout }] : [],
      }))
      const { default: Page } = await import('@/app/(frontend)/(pages)/[...slug]/page')
      const { ProductCopyPreview } = await import('@/app/(frontend)/_components/ProductCopyPreview')
      const portal = await Page({ params: Promise.resolve({ slug: [...path] }), searchParams: Promise.resolve({}) })
      const preview = await ProductCopyPreview({
        root: '/ui-copy-review/published-form/fixed',
        target:
          slug === 'home'
            ? { kind: 'informational-page', page: 'home', locale: 'en' }
            : { kind: 'imprint', locale: 'en' },
        title: 'Review fixture',
      })

      for (const page of [preview, portal]) {
        mocks.captureCmsForm.mockClear()
        await new Response(await renderToReadableStream(page)).text()
        expect(mocks.captureCmsForm).toHaveBeenCalledOnce()
        const [form] = mocks.captureCmsForm.mock.calls[0]!
        const { unmount } = render(form)
        fireEvent.click(screen.getByRole('button', { name: submitLabel }))

        if (page === preview) {
          await screen.findByRole('status')
          expect(mocks.submitCmsForm).not.toHaveBeenCalled()
          expect(mocks.routerPush).not.toHaveBeenCalled()
        } else {
          await waitFor(() => expect(mocks.routerPush).toHaveBeenCalledWith(redirect))
          expect(mocks.submitCmsForm).toHaveBeenCalledWith({ formId: '21', values: {} })
        }
        unmount()
      }
    },
  )

  it.each(['de', 'en'] as const)('keeps category navigation in the fixed %s copy review', async (locale) => {
    const root = '/ui-copy-review/00000000-0000-0000-0000-000000000001/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const { renderFullHome } = await import('@/app/(frontend)/_data/fullHome')
    const markup = renderToStaticMarkup(await renderFullHome(locale, { previewRoot: root }))

    expect(markup).toContain(`href="${root}${locale === 'en' ? '/en' : ''}/listing-comparison"`)
  })

  it('submits the English preview search with its review revision and budget', async () => {
    const root = '/ui-copy-review/00000000-0000-0000-0000-000000000001/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const landing = cloneBaselineLandingPages('en')
    landing.home.testimonials = []
    mocks.payloadFindGlobalMock.mockResolvedValue(landing)
    mocks.payloadFindMock.mockImplementation(async ({ collection }) => ({
      docs: collection === 'pages' ? [{ id: 1, slug: 'home', layout: [] }] : [],
    }))
    const { ProductCopyPreview } = await import('@/app/(frontend)/_components/ProductCopyPreview')
    render(
      await ProductCopyPreview({
        root,
        title: 'Review fixture',
        target: { kind: 'informational-page', page: 'home', locale: 'en' },
      }),
    )

    const budget = screen.getByRole('spinbutton')
    fireEvent.change(budget, { target: { value: '5000' } })
    fireEvent.submit(budget.closest('form')!)

    expect(mocks.routerPush).toHaveBeenCalledWith(root + '/en/listing-comparison?budget=5000')
  })

  it('keeps clinic partner category links in the review', async () => {
    const root = '/ui-copy-review/00000000-0000-0000-0000-000000000001/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const landing = cloneBaselineLandingPages()
    mocks.payloadFindGlobalMock.mockImplementation(async ({ slug }) => ({
      ...(slug === 'partnerLanding' ? landing.clinicPartners : landing.about),
      _status: 'published',
    }))
    const { renderClinicPartnerPage } = await import('@/app/(frontend)/partners/clinics/ClinicPartnerPage')
    const markup = renderToStaticMarkup(await renderClinicPartnerPage('de', root))

    expect(markup).toContain('href="' + root + '/listing-comparison"')
  })

  it('updates both languages of the editorial byline when the selected revision changes over warm teaser data', async () => {
    const landingPages = cloneBaselineLandingPages()
    landingPages.home.blogTeaser = { title: 'Published teaser section fixture' }
    mocks.payloadFindGlobalMock.mockResolvedValue(landingPages)
    mocks.getCachedLandingPostTeasersMock.mockResolvedValue([
      {
        post: { id: 1, title: 'Published German title', slug: 'fixture-de' },
        locale: 'de',
        canonicalPath: '/posts/fixture-de',
      },
      {
        post: { id: 2, title: 'Published English title', slug: 'fixture-en' },
        locale: 'en',
        canonicalPath: '/posts/fixture-en',
      },
    ])
    const page = await import('@/app/(frontend)/page')

    const first = renderToStaticMarkup(await page.default({}))
    expect(first).toContain('Test editorial byline de one')
    expect(first).toContain('Test editorial byline en one')

    mocks.copyRevision = 'two'
    const second = renderToStaticMarkup(await page.default({}))
    expect(second).toContain('Test editorial byline de two')
    expect(second).toContain('Test editorial byline en two')
    expect(second).toContain('Published German title')
    expect(second).toContain('Published English title')
  })

  it('fails fast when regular landing content global is missing', async () => {
    mocks.payloadFindGlobalMock.mockResolvedValueOnce(null)

    const pageModule = await import('@/app/(frontend)/page')

    await expect(pageModule.default({})).rejects.toThrow(
      'Landing pages global is missing. Run the baseline seed before rendering landing routes.',
    )
  })

  it('returns CMS homepage metadata when landing request header is missing', async () => {
    const landingPages = cloneBaselineLandingPages()
    landingPages.home.seo = { title: 'Test homepage title', description: 'Test homepage description' }
    mocks.payloadFindGlobalMock.mockResolvedValueOnce(landingPages)
    const pageModule = await import('@/app/(frontend)/page')
    const metadata = await pageModule.generateMetadata()

    expect(metadata).toMatchObject({
      title: 'Test homepage title | findmydoc',
      description: 'Test homepage description',
      alternates: { canonical: '/' },
    })
  })

  it('advertises a reciprocal alternate once the English CMS home is published', async () => {
    mocks.payloadFindMock.mockImplementation(({ collection, locale }) => ({
      docs: collection === 'pages' && locale === 'en' ? [{ slug: 'home' }] : [],
    }))
    const pageModule = await import('@/app/(frontend)/page')

    expect((await pageModule.generateMetadata()).alternates).toEqual({
      canonical: '/',
      languages: { de: '/', en: '/en', 'x-default': '/' },
    })
  })
})
