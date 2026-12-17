import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const reactCacheResolverMock = vi.fn()

  return {
    buildArticlePageJsonLdMock: vi.fn(() => [{ '@type': 'Article' }]),
    estimateReadMinutesMock: vi.fn(() => 5),
    draftModeMock: vi.fn(),
    headersMock: vi.fn(),
    findPostBySlugMock: vi.fn(),
    generateMetaMock: vi.fn((args: unknown) => args),
    getCachedPublicPostRouteMock: vi.fn(),
    getPayloadMock: vi.fn(),
    payloadAuthMock: vi.fn(),
    payloadRedirectsComponent: vi.fn(() => null),
    postHeroComponent: vi.fn(({ title }: { title: string }) => <h1>{title}</h1>),
    postShareActionBarComponent: vi.fn(() => null),
    reactCacheMock: vi.fn((callback: (...args: unknown[]) => unknown) => {
      const entries = new Map<string, unknown>()
      reactCacheResolverMock.mockImplementation((...args: unknown[]) => {
        const key = JSON.stringify(args)

        if (!entries.has(key)) {
          entries.set(key, callback(...args))
        }

        return entries.get(key)
      })

      return reactCacheResolverMock
    }),
    reactCacheResolverMock,
    relatedPostsComponent: vi.fn(() => null),
    richTextComponent: vi.fn(() => null),
    disclaimerNoticeComponent: vi.fn(() => null),
    jsonLdScriptComponent: vi.fn(() => null),
    resolveMediaImageMock: vi.fn<() => unknown>(() => undefined),
  }
})

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()

  return {
    ...actual,
    cache: mocks.reactCacheMock,
  }
})

vi.mock('@/app/(frontend)/_data/holdingLegalLinks', () => ({
  getPublicHomeDestination: async (_locale: 'de' | 'en', holding: boolean) =>
    holding ? { href: '/en', hrefLang: 'en' } : { href: '/', hrefLang: 'de' },
}))

vi.mock('next/headers', () => ({
  draftMode: mocks.draftModeMock,
  headers: mocks.headersMock,
}))

vi.mock('next-intl/server', () => ({
  getTranslations:
    async ({ locale }: { locale?: string } = {}) =>
    (key: string) =>
      `${locale ?? 'en'} ${key} fixture`,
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

vi.mock('@/features/aiImageDisclosure/loadAiImageDisclosureSettings', () => ({
  loadAiImageDisclosureSettings: async () => ({}),
}))

vi.mock('@/app/(frontend)/_components/PayloadRedirects', () => ({
  PayloadRedirects: mocks.payloadRedirectsComponent,
}))

vi.mock('@/components/organisms/Heroes/PostHero', () => ({
  PostHero: mocks.postHeroComponent,
}))

vi.mock('@/app/(frontend)/posts/[slug]/PostShareActionBar', () => ({
  PostShareActionBar: mocks.postShareActionBarComponent,
}))

vi.mock('@/blocks/RelatedPosts/Component', () => ({
  RelatedPosts: mocks.relatedPostsComponent,
}))

vi.mock('@/blocks/_shared/RichText', () => ({
  default: mocks.richTextComponent,
}))

vi.mock('@/components/molecules/DisclaimerNotice', () => ({
  DisclaimerNotice: mocks.disclaimerNoticeComponent,
}))

vi.mock('@/utilities/blog/calculateReadTime', () => ({
  estimateReadMinutes: mocks.estimateReadMinutesMock,
}))

vi.mock('@/utilities/media/resolveMediaImage', () => ({
  resolveMediaImage: mocks.resolveMediaImageMock,
}))

vi.mock('@/utilities/generateMeta', () => ({
  generateMeta: mocks.generateMetaMock,
}))

vi.mock('@/utilities/content/serverData', () => ({
  findPostBySlug: mocks.findPostBySlugMock,
  getCachedPublicPostRoute: mocks.getCachedPublicPostRouteMock,
}))

vi.mock('@/utilities/structuredData', () => ({
  buildArticlePageJsonLd: mocks.buildArticlePageJsonLdMock,
  JsonLdScript: mocks.jsonLdScriptComponent,
}))

type ReactNodeLike = React.ReactNode

const findElementByType = (node: ReactNodeLike, type: unknown): React.ReactElement<Record<string, unknown>> | null => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElementByType(child, type)
      if (match) {
        return match
      }
    }

    return null
  }

  if (!React.isValidElement(node)) {
    return null
  }

  const element = node as React.ReactElement<{ children?: ReactNodeLike }>

  if (element.type === type) {
    return element as React.ReactElement<Record<string, unknown>>
  }

  return findElementByType(element.props.children, type)
}

describe('frontend post detail route', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    mocks.draftModeMock.mockResolvedValue({ isEnabled: false })
    mocks.headersMock.mockResolvedValue(new Headers())
    mocks.payloadAuthMock.mockResolvedValue({ user: null })
    mocks.getPayloadMock.mockResolvedValue({ auth: mocks.payloadAuthMock })
    mocks.resolveMediaImageMock.mockReturnValue({
      src: '/api/platformContentMedia/file/post-hero.webp',
      alt: 'Hallo Welt',
      sizes: '100vw',
      quality: 75,
    })
    mocks.getCachedPublicPostRouteMock.mockResolvedValue({
      locale: 'de',
      canonicalPath: '/posts/hello-world',
      post: {
        slug: 'hello-world',
        title: 'Hallo Welt',
        excerpt: 'Deutscher Auszug.',
        heroImage: {
          url: '/api/platformContentMedia/file/post-hero.webp',
          alt: 'Hallo Welt',
        },
        content: {
          root: {
            type: 'root',
            children: [],
            direction: null,
            format: '',
            indent: 0,
            version: 1,
          },
        },
        categories: [42],
        categoryLabel: { title: 'Dental Care', lang: 'en' },
        populatedAuthors: [{ name: 'Ada' }],
        publishedAt: '2026-01-01T00:00:00.000Z',
        relatedPosts: [{ slug: 'related-post', title: 'Verwandter Beitrag' }],
      },
    })
  })

  it('renders only the published article for a Copy preview even when the staff user enabled CMS Draft Mode', async () => {
    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })
    mocks.payloadAuthMock.mockResolvedValue({ user: { collection: 'platformStaff' } })
    mocks.getCachedPublicPostRouteMock.mockResolvedValue({
      locale: 'de',
      canonicalPath: '/posts/hello-world',
      post: { slug: 'hello-world', title: 'Published article fixture' },
    })
    mocks.findPostBySlugMock.mockResolvedValue({ slug: 'hello-world', title: 'Private draft article fixture' })

    const { renderPublishedPostPreview } = await import('@/app/(frontend)/posts/[slug]/postDetail')
    const markup = renderToStaticMarkup(await renderPublishedPostPreview('hello-world', 'de', '/test-copy-preview'))

    expect(markup).toContain('<h1>Published article fixture</h1>')
    expect(markup).not.toContain('Private draft article fixture')
    expect(mocks.findPostBySlugMock).not.toHaveBeenCalled()
  })

  it('uses the unprefixed German canonical for a public transition query URL', async () => {
    const { generateMetadata } = await import('@/app/(frontend)/posts/[slug]/page')
    await generateMetadata({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({ locale: 'de' }),
    })
    expect(mocks.generateMetaMock).toHaveBeenCalledWith(expect.objectContaining({ path: '/posts/hello-world' }))
  })

  it('keeps localized navigation and share paths while redirect matching stays canonical', async () => {
    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({ locale: 'de' }),
    })

    expect(pageModule.dynamic).toBe('force-dynamic')
    expect(mocks.getCachedPublicPostRouteMock).toHaveBeenCalledWith('hello-world', 'de')
    expect(mocks.findPostBySlugMock).not.toHaveBeenCalled()
    expect(mocks.getPayloadMock).not.toHaveBeenCalled()
    expect(mocks.resolveMediaImageMock).toHaveBeenCalledWith(
      {
        url: '/api/platformContentMedia/file/post-hero.webp',
        alt: 'Hallo Welt',
      },
      {
        fallbackAlt: 'Hallo Welt',
        usage: 'hero',
      },
    )

    const redirectElement = findElementByType(result, mocks.payloadRedirectsComponent) as React.ReactElement<{
      disableNotFound?: boolean
      url: string
    }> | null
    expect(redirectElement?.props.url).toBe('/posts/hello-world')
    expect(redirectElement?.props.disableNotFound).toBe(true)

    const heroElement = findElementByType(result, mocks.postHeroComponent) as React.ReactElement<{
      breadcrumbs: Array<{ href: string; label: string }>
      image?: {
        alt: string
        quality: number
        sizes: string
        src: string
      }
    }> | null
    expect(heroElement?.props.breadcrumbs).toEqual([
      { label: 'de navigation.home fixture', href: '/', hrefLang: 'de' },
      { label: 'de navigation.blog fixture', href: '/posts' },
      { label: 'Hallo Welt', href: '/posts/hello-world', lang: 'de' },
    ])
    expect(heroElement?.props).toMatchObject({ categories: ['Dental Care'], categoryLang: 'en' })
    expect(heroElement?.props.image).toEqual({
      src: '/api/platformContentMedia/file/post-hero.webp',
      alt: 'Hallo Welt',
      sizes: '100vw',
      quality: 75,
    })

    expect(mocks.buildArticlePageJsonLdMock).toHaveBeenCalledWith(
      expect.objectContaining({
        authorName: 'Ada',
        breadcrumbs: heroElement?.props.breadcrumbs,
        description: 'Deutscher Auszug.',
        imageUrl: '/api/platformContentMedia/file/post-hero.webp',
        path: '/posts/hello-world',
        publishedAt: '2026-01-01T00:00:00.000Z',
        title: 'Hallo Welt',
      }),
    )
    const jsonLdElement = findElementByType(result, mocks.jsonLdScriptComponent) as React.ReactElement<{
      data: unknown
    }> | null
    expect(jsonLdElement?.props.data).toEqual([{ '@type': 'Article' }])

    const shareElement = findElementByType(result, mocks.postShareActionBarComponent) as React.ReactElement<{
      backLink: { href: string; label: string }
      shareUrl: string
    }> | null
    expect(shareElement?.props.backLink).toEqual({
      label: 'de article.back fixture',
      href: '/posts',
    })
    expect(shareElement?.props.shareUrl).toBe('/posts/hello-world')

    const relatedPostsElement = findElementByType(result, mocks.relatedPostsComponent) as React.ReactElement<{
      contentLocale: { fallbackLocale: false; locale: 'de' }
    }> | null
    expect(relatedPostsElement?.props.contentLocale).toEqual({
      locale: 'de',
      fallbackLocale: false,
    })

    const richTextElement = findElementByType(result, mocks.richTextComponent)
    expect(richTextElement).toBeNull()

    const disclaimerElement = findElementByType(result, mocks.disclaimerNoticeComponent) as React.ReactElement<{
      copy: string
      accessibleLabel: string
      variant: string
      standalone: boolean
    }> | null
    expect(disclaimerElement?.props.accessibleLabel).toBe('de article.disclaimerLabel fixture')
    expect(disclaimerElement?.props.variant).toBe('slim-notice-bar')
    expect(disclaimerElement?.props.standalone).toBe(true)
  })

  it('uses German actions and disclaimer in a German article', async () => {
    const { default: PostPage } = await import('@/app/(frontend)/posts/[slug]/page')
    const result = await PostPage({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({}),
    })

    expect(findElementByType(result, 'article')?.props.lang).toBe('de')
    expect(findElementByType(result, mocks.postShareActionBarComponent)?.props.shareLabel).toBe(
      'de article.share fixture',
    )
    expect(findElementByType(result, mocks.disclaimerNoticeComponent)?.props.copy).toBe('de article.disclaimer fixture')
  })

  it('emits the English canonical and bidirectional hreflang for a public pair', async () => {
    const languagePaths = {
      de: '/posts/gruener-tee',
      en: '/en/posts/green-tea',
      'x-default': '/posts/gruener-tee',
    }
    mocks.getCachedPublicPostRouteMock.mockResolvedValueOnce({
      locale: 'en',
      canonicalPath: languagePaths.en,
      languagePaths,
      post: { slug: 'green-tea', title: 'Green tea' },
    })

    const { generateMetadata } = await import('@/app/(frontend)/en/posts/[slug]/page')
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: 'green-tea' }),
      searchParams: Promise.resolve({}),
    })

    expect(metadata.alternates).toEqual({ canonical: languagePaths.en, languages: languagePaths })
  })

  it('titles a noindex notice for an unavailable English Post', async () => {
    mocks.getCachedPublicPostRouteMock.mockResolvedValue(null)
    mocks.headersMock.mockResolvedValue(new Headers({ 'x-fmd-cms-translation-source': '/posts/gruener-tee' }))

    const { default: PostPage, generateMetadata } = await import('@/app/(frontend)/en/posts/[slug]/page')
    const args = { params: Promise.resolve({ slug: 'green-tea' }), searchParams: Promise.resolve({}) }
    const notice = renderToStaticMarkup(await PostPage(args))

    expect(notice).toContain('href="/posts/gruener-tee"')
    expect(notice).toContain('href="/en/posts"')
    expect(await generateMetadata(args)).toEqual({
      title: expect.stringMatching(/\S/),
      robots: { index: false, follow: false },
    })

    mocks.headersMock.mockResolvedValue(new Headers())
    expect(await generateMetadata(args)).not.toHaveProperty('title')
  })

  it('routes unknown public slugs through the redirect and not-found boundary', async () => {
    mocks.getCachedPublicPostRouteMock.mockResolvedValueOnce(null)

    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'missing-post' }),
      searchParams: Promise.resolve({}),
    })

    const redirectElement = findElementByType(result, mocks.payloadRedirectsComponent) as React.ReactElement<{
      disableNotFound?: boolean
      url: string
    }> | null

    expect(redirectElement?.props).toEqual({ url: '/posts/missing-post' })
    expect(findElementByType(result, mocks.postHeroComponent)).toBeNull()
  })

  it('shares one primitive-keyed React cache resolver between metadata and page rendering', async () => {
    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')

    await pageModule.generateMetadata({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({ locale: 'de' }),
    })
    await pageModule.default({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({ locale: 'de' }),
    })

    expect(mocks.reactCacheResolverMock).toHaveBeenNthCalledWith(1, 'hello-world', 'de', 'de')
    expect(mocks.reactCacheResolverMock).toHaveBeenNthCalledWith(2, 'hello-world', 'de', 'de')
    expect(mocks.draftModeMock).toHaveBeenCalledTimes(1)
    expect(mocks.getCachedPublicPostRouteMock).toHaveBeenCalledTimes(1)
  })

  it('disables draft access for anonymous temporary landing requests', async () => {
    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })
    mocks.headersMock.mockResolvedValue(new Headers({ 'x-temporary-landing-mode': '1' }))

    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({}),
    })

    expect(mocks.getCachedPublicPostRouteMock).toHaveBeenCalledWith('hello-world', 'de')
    expect(mocks.findPostBySlugMock).not.toHaveBeenCalled()
    expect(mocks.payloadAuthMock).not.toHaveBeenCalled()
    expect(findElementByType(result, mocks.jsonLdScriptComponent)?.props.data).toEqual([{ '@type': 'Article' }])
  })

  it('falls back to published data when a stale draft cookie has no current user', async () => {
    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })

    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({}),
    })

    expect(mocks.payloadAuthMock).toHaveBeenCalledWith({ headers: expect.any(Headers) })
    expect(mocks.getCachedPublicPostRouteMock).toHaveBeenCalledWith('hello-world', 'de')
    expect(mocks.findPostBySlugMock).not.toHaveBeenCalled()
    expect(findElementByType(result, mocks.jsonLdScriptComponent)?.props.data).toEqual([{ '@type': 'Article' }])
  })

  it.each(['clinicStaff', 'patients'] as const)('does not authorize %s users for draft reads', async (collection) => {
    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })
    mocks.payloadAuthMock.mockResolvedValue({ user: { collection, id: 'non-platform-user' } })

    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')
    await pageModule.default({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({}),
    })

    expect(mocks.getCachedPublicPostRouteMock).toHaveBeenCalledOnce()
    expect(mocks.findPostBySlugMock).not.toHaveBeenCalled()
  })

  it('falls back to published data when current authentication fails', async () => {
    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })
    mocks.payloadAuthMock.mockRejectedValue(new Error('stale session'))

    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')

    await expect(
      pageModule.default({
        params: Promise.resolve({ slug: 'hello-world' }),
        searchParams: Promise.resolve({}),
      }),
    ).resolves.toBeDefined()
    expect(mocks.getCachedPublicPostRouteMock).toHaveBeenCalledOnce()
    expect(mocks.findPostBySlugMock).not.toHaveBeenCalled()
  })

  it('keeps authorized platform staff draft access when temporary landing headers are absent', async () => {
    mocks.draftModeMock.mockResolvedValue({ isEnabled: true })
    mocks.payloadAuthMock.mockResolvedValue({ user: { collection: 'platformStaff', id: 'platform-user' } })
    mocks.findPostBySlugMock.mockResolvedValue({
      slug: 'hello-world',
      title: 'Hallo Welt',
      content: { root: { children: [] } },
    })

    const pageModule = await import('@/app/(frontend)/posts/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'hello-world' }),
      searchParams: Promise.resolve({}),
    })

    expect(mocks.findPostBySlugMock).toHaveBeenCalledWith(
      expect.objectContaining({ auth: mocks.payloadAuthMock }),
      'hello-world',
      true,
      { locale: 'de', fallbackLocale: false },
    )
    expect(mocks.getCachedPublicPostRouteMock).not.toHaveBeenCalled()
    expect(findElementByType(result, mocks.jsonLdScriptComponent)?.props.data).toBeNull()
  })
})
