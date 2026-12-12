import type { Payload } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import {
  countPublishedPosts,
  findLatestPosts,
  findPageBySlug,
  findPublicPageRoute,
  findPageSitemapDocs,
  findPostBySlug,
  findPostSitemapDocs,
  findPublishedPostsPage,
  POST_DETAIL_SELECT,
  POST_LATEST_SELECT,
  POST_LIST_SELECT,
  POST_SITEMAP_SELECT,
  PAGE_DETAIL_SELECT,
  PAGE_SITEMAP_SELECT,
} from '@/utilities/content/serverData'

function createPayloadMock() {
  const findMock = vi.fn()
  const countMock = vi.fn()

  return {
    payload: {
      find: findMock,
      count: countMock,
    } as unknown as Payload,
    findMock,
    countMock,
  }
}

describe('content server data helpers', () => {
  it('reuses the standard post list query shape for latest cards', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValue({ docs: [{ id: 1, slug: 'latest-post' }], totalDocs: 1, totalPages: 1 })

    const docs = await findLatestPosts(payload, 3)

    expect(docs).toEqual([{ id: 1, slug: 'latest-post' }])
    expect(findMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'posts',
        depth: 1,
        draft: false,
        limit: 3,
        pagination: false,
        overrideAccess: false,
        sort: '-publishedAt',
        where: { _status: { equals: 'published' } },
        select: POST_LATEST_SELECT,
      }),
    )
    expect(POST_LATEST_SELECT).toBe(POST_LIST_SELECT)
  })

  it('passes content locale through latest post queries', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValue({ docs: [], totalDocs: 0, totalPages: 0 })

    await findLatestPosts(payload, 3, { locale: 'de', fallbackLocale: 'en' })

    expect(findMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fallbackLocale: false,
        locale: 'de',
        select: POST_LIST_SELECT,
      }),
    )
  })

  it('keeps the paginated post archive filter and count semantics intact', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValue({
      docs: [{ id: 2, slug: 'page-2' }],
      totalDocs: 24,
      totalPages: 2,
      page: 2,
    })

    const result = await findPublishedPostsPage(payload, {
      limit: 12,
      page: 2,
      where: { categories: { in: [11, 12] } },
    })

    expect(result.docs).toEqual([{ id: 2, slug: 'page-2' }])
    expect(findMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'posts',
        depth: 1,
        draft: false,
        limit: 12,
        page: 2,
        pagination: true,
        overrideAccess: false,
        where: {
          and: [{ _status: { equals: 'published' } }, { categories: { in: [11, 12] } }],
        },
        select: POST_LIST_SELECT,
      }),
    )
  })

  it('passes content locale through paginated post archive queries', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValue({
      docs: [{ id: 22, slug: 'seite-2', title: 'Zweite Seite' }],
      totalDocs: 12,
      totalPages: 1,
      page: 1,
    })

    await findPublishedPostsPage(payload, {
      contentLocale: {
        locale: 'de',
        fallbackLocale: false,
      },
      limit: 12,
      pagination: false,
    })

    expect(findMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'posts',
        fallbackLocale: false,
        locale: 'de',
        overrideAccess: false,
      }),
    )
  })

  it('switches the post slug lookup between published and draft mode', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValueOnce({
      docs: [{ id: 3, slug: 'hello-world', relatedPosts: [11, 12] }],
    })
    findMock.mockResolvedValueOnce({
      docs: [
        { id: 11, slug: 'related-a', populatedAuthors: [{ id: '1', name: 'Ada' }] },
        { id: 12, slug: 'related-b', populatedAuthors: [{ id: '2', name: 'Grace' }] },
      ],
    })
    findMock.mockResolvedValueOnce({ docs: [{ id: 4, slug: 'draft-post' }] })

    const publishedPost = await findPostBySlug(payload, 'hello-world')
    const draftPost = await findPostBySlug(payload, 'draft-post', true)

    expect(publishedPost).toEqual({
      id: 3,
      slug: 'hello-world',
      relatedPosts: [
        { id: 11, slug: 'related-a', populatedAuthors: [{ id: '1', name: 'Ada' }] },
        { id: 12, slug: 'related-b', populatedAuthors: [{ id: '2', name: 'Grace' }] },
      ],
    })
    expect(draftPost).toEqual({ id: 4, slug: 'draft-post' })
    expect(findMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        collection: 'posts',
        depth: 1,
        draft: false,
        limit: 1,
        pagination: false,
        overrideAccess: false,
        where: {
          and: [{ _status: { equals: 'published' } }, { slug: { equals: 'hello-world' } }],
        },
        select: POST_DETAIL_SELECT,
      }),
    )
    expect(findMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        collection: 'posts',
        depth: 1,
        draft: false,
        limit: 2,
        pagination: false,
        overrideAccess: false,
        where: {
          and: [{ _status: { equals: 'published' } }, { id: { in: [11, 12] } }],
        },
      }),
    )
    expect(findMock).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        collection: 'posts',
        depth: 1,
        draft: true,
        limit: 1,
        pagination: false,
        overrideAccess: true,
        where: { slug: { equals: 'draft-post' } },
        select: POST_DETAIL_SELECT,
      }),
    )
    expect(findMock.mock.calls[0]?.[0]).not.toHaveProperty('populate')
    expect(findMock.mock.calls[2]?.[0]).not.toHaveProperty('populate')
  })

  it('passes locale-aware lookup options through post detail and related-post queries', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValueOnce({
      docs: [{ id: 13, slug: 'hello-world', title: 'Hallo Welt', relatedPosts: [21] }],
    })
    findMock.mockResolvedValueOnce({
      docs: [{ id: 21, slug: 'related-a', title: 'Verwandter Beitrag' }],
    })

    const localizedPost = await findPostBySlug(payload, 'hello-world', false, {
      locale: 'de',
      fallbackLocale: false,
    })

    expect(localizedPost).toEqual({
      id: 13,
      slug: 'hello-world',
      title: 'Hallo Welt',
      relatedPosts: [{ id: 21, slug: 'related-a', title: 'Verwandter Beitrag' }],
    })
    expect(findMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        collection: 'posts',
        draft: false,
        fallbackLocale: false,
        locale: 'de',
        overrideAccess: false,
      }),
    )
    expect(findMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        collection: 'posts',
        draft: false,
        fallbackLocale: false,
        locale: 'de',
        overrideAccess: false,
      }),
    )
  })

  it('exposes the dedicated post sitemap query and published count', async () => {
    const { payload, findMock, countMock } = createPayloadMock()
    findMock.mockResolvedValueOnce({ docs: [{ id: 5, slug: 'sitemap-post', updatedAt: '2026-01-01T00:00:00.000Z' }] })
    countMock.mockResolvedValue({ totalDocs: 17 })

    const sitemapDocs = await findPostSitemapDocs(payload)
    const totalDocs = await countPublishedPosts(payload)

    expect(sitemapDocs).toEqual([{ id: 5, slug: 'sitemap-post', updatedAt: '2026-01-01T00:00:00.000Z' }])
    expect(totalDocs).toBe(17)
    expect(findMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        collection: 'posts',
        depth: 0,
        draft: false,
        locale: 'de',
        fallbackLocale: false,
        limit: 0,
        pagination: false,
        overrideAccess: false,
        where: { _status: { equals: 'published' } },
        select: POST_SITEMAP_SELECT,
      }),
    )
    expect(countMock).toHaveBeenCalledWith({
      collection: 'posts',
      locale: 'en',
      overrideAccess: false,
      where: { _status: { equals: 'published' } },
    })
  })

  it('supports page detail reads and sitemap docs', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValueOnce({ docs: [{ id: 7, slug: 'about', layout: [] }] })
    findMock.mockResolvedValueOnce({ docs: [{ id: 9, slug: 'sitemap-page', updatedAt: '2026-01-01T00:00:00.000Z' }] })

    const page = await findPageBySlug(payload, 'about')
    const sitemapDocs = await findPageSitemapDocs(payload)

    expect(page).toEqual({ id: 7, slug: 'about', layout: [] })
    expect(sitemapDocs).toEqual([{ id: 9, slug: 'sitemap-page', updatedAt: '2026-01-01T00:00:00.000Z' }])
    expect(findMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        collection: 'pages',
        depth: 1,
        draft: false,
        limit: 1,
        pagination: false,
        overrideAccess: false,
        where: {
          and: [{ _status: { equals: 'published' } }, { slug: { equals: 'about' } }],
        },
        select: PAGE_DETAIL_SELECT,
      }),
    )
    expect(findMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        collection: 'pages',
        depth: 0,
        limit: 1000,
        pagination: false,
        overrideAccess: false,
        select: PAGE_SITEMAP_SELECT,
      }),
    )
  })

  it.each([
    ['de', 'en/old-page'],
    ['en', 'posts/old-page'],
  ] as const)('excludes historical %s Pages shadowed by a different public route', async (locale, slug) => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValueOnce({
      docs: [
        { id: 8, slug },
        { id: 9, slug: 'open-page' },
      ],
    })

    expect(await findPageSitemapDocs(payload, locale)).toEqual([{ id: 9, slug: 'open-page' }])
  })

  it('does not advertise a shadowed English canonical from a legacy Page alias', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [{ id: 7, slug: 'posts/old-page', layout: [] }] })

    expect(await findPublicPageRoute(payload, 'old-alias', 'de')).toBeNull()
  })

  it('passes locale-aware lookup options through page detail queries', async () => {
    const { payload, findMock } = createPayloadMock()
    findMock.mockResolvedValueOnce({ docs: [{ id: 10, slug: 'about', title: 'Uber uns', layout: [] }] })

    const page = await findPageBySlug(payload, 'about', false, {
      locale: 'de',
      fallbackLocale: false,
    })

    expect(page).toEqual({ id: 10, slug: 'about', title: 'Uber uns', layout: [] })
    expect(findMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'pages',
        draft: false,
        fallbackLocale: false,
        locale: 'de',
        overrideAccess: false,
      }),
    )
  })
})
