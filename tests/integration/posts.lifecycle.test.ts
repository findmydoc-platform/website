import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest'
import { getPayload, handleEndpoints } from 'payload'
import type { Payload } from 'payload'
import { revalidatePath, revalidateTag } from 'next/cache'
import config from '@payload-config'

import { ensureBaseline } from '../fixtures/ensureBaseline'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { buildRichText, buildRichTextWithInternalPostLink } from '../fixtures/richText'
import { testSlug } from '../fixtures/testSlug'
import { slugify } from '@/utilities/slugify'
import * as supabaseIdentity from '@/auth/utilities/jwtValidation'
import {
  findPostBySlug,
  findPublicPostRoute,
  findPublishedPostsPage,
  findPostSitemapDocs,
} from '@/utilities/content/serverData'
import type { Post, Tag, Category, PlatformStaff } from '@/payload-types'
import demoPosts from '@/endpoints/seed/data/demo/posts.json'
import { importCollection } from '@/endpoints/seed/utils/import-collection'
import * as seedFiles from '@/endpoints/seed/utils/load-json'
import { createStableIdResolvers } from '@/endpoints/seed/utils/resolvers'

type CreatedUser = {
  platformStaffId: number
  name: string
}

type PostCreateData = Partial<Omit<Post, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>> &
  Pick<Post, 'title' | 'content' | 'excerpt' | 'slug'>

const buildPostData = (args: {
  title: string
  tagId?: number
  categoryId?: number
  authorId?: number
  status?: 'draft' | 'published'
  includeMeta?: boolean
}): PostCreateData => ({
  title: args.title,
  content: buildRichText('Post content for integration tests.'),
  excerpt: 'Short excerpt used for previews.',
  tags: args.tagId ? [args.tagId] : undefined,
  categories: args.categoryId ? [args.categoryId] : undefined,
  authors: args.authorId ? [args.authorId] : undefined,
  _status: args.status ?? 'draft',
  meta: args.includeMeta
    ? {
        title: `${args.title} SEO title`,
        description: 'SEO description for integration tests.',
      }
    : undefined,
  slug: slugify(args.title),
})

describe('Posts integration - lifecycle and access', () => {
  let payload: Payload
  const slugPrefix = slugify(testSlug('posts.lifecycle.test.ts'))
  const createdPlatformStaffIds: Array<number> = []

  const ensureTag = async (): Promise<number> => {
    const res = await payload.find({ collection: 'tags', limit: 1, overrideAccess: true, depth: 0 })
    const doc = res.docs[0]
    if (doc) return Number(doc.id)

    const name = `${slugPrefix}-tag`
    const created = await payload.create({
      collection: 'tags',
      data: { name, slug: slugify(name) } as unknown as Tag,
      overrideAccess: true,
    })
    return Number(created.id)
  }

  const ensureCategory = async (): Promise<number> => {
    const res = await payload.find({ collection: 'categories', limit: 1, overrideAccess: true, depth: 0 })
    const doc = res.docs[0]
    if (doc) return Number(doc.id)

    const title = `${slugPrefix}-category`
    const created = await payload.create({
      collection: 'categories',
      data: { title, slug: slugify(title) } as unknown as Category,
      overrideAccess: true,
    })
    return Number(created.id)
  }

  const createAuthor = async (identifier: string): Promise<CreatedUser> => {
    const platformStaff = await payload.create({
      collection: 'platformStaff',
      data: {
        email: `${identifier}@findmydoc.eu`,
        supabaseUserId: `sb-${identifier}`,
        firstName: 'Post',
        lastName: 'Author',
        role: 'support',
      } as unknown as PlatformStaff,
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })

    createdPlatformStaffIds.push(Number(platformStaff.id))

    return {
      platformStaffId: Number(platformStaff.id),
      name: `${platformStaff.firstName} ${platformStaff.lastName}`,
    }
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
  })

  afterAll(async () => {
    await payload?.destroy()
  })

  afterEach(async () => {
    await cleanupTestEntities(payload, 'posts', slugPrefix)

    while (createdPlatformStaffIds.length) {
      const id = createdPlatformStaffIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'platformStaff', id, overrideAccess: true })
      } catch {}
    }
  })

  it('publishes the active Post locale without exposing the other locale’s draft', async () => {
    const deTitle = `${slugPrefix} Deutscher Artikel`
    const enTitle = `${slugPrefix} English article`
    const de = buildPostData({ title: deTitle, includeMeta: true })
    const en = buildPostData({ title: enTitle, includeMeta: true })
    const created = await payload.create({
      collection: 'posts',
      locale: 'de',
      data: de,
      draft: true,
      context: { disableRevalidate: true },
    })
    await payload.update({
      collection: 'posts',
      id: created.id,
      locale: 'en',
      data: en,
      draft: true,
      context: { disableRevalidate: true },
    })
    await payload.update({
      collection: 'posts',
      id: created.id,
      locale: 'de',
      publishSpecificLocale: 'de',
      fallbackLocale: false,
      data: { ...de, _status: 'published' },
      draft: false,
      context: { disableRevalidate: true },
    })

    const read = (locale: 'de' | 'en', slug: string) =>
      payload.find({
        collection: 'posts',
        locale,
        draft: false,
        fallbackLocale: false,
        overrideAccess: false,
        where: { slug: { equals: slug } },
      })
    const deSlug = slugify(deTitle)
    const enSlug = slugify(enTitle)
    expect((await read('de', deSlug)).docs).toMatchObject([{ id: created.id, title: deTitle, slug: deSlug }])
    expect((await read('en', enSlug)).docs).toEqual([])
    expect((await read('en', deSlug)).docs).toEqual([])
    const anonymousDraftRequest = await payload.find({
      collection: 'posts',
      locale: 'en',
      draft: true,
      fallbackLocale: 'de',
      overrideAccess: false,
      where: { id: { equals: created.id } },
    })
    expect(anonymousDraftRequest.docs).toEqual([])
    expect(await findPublicPostRoute(payload, enSlug, 'en')).toBeNull()
    const germanRoute = await findPublicPostRoute(payload, deSlug, 'de')
    expect(germanRoute?.canonicalPath).toBe(`/posts/${deSlug}`)
    expect(germanRoute?.languagePaths).toBeUndefined()

    await payload.update({
      collection: 'posts',
      id: created.id,
      locale: 'en',
      publishSpecificLocale: 'en',
      fallbackLocale: false,
      data: { ...en, _status: 'published' },
      draft: false,
      context: { disableRevalidate: true },
    })

    expect((await read('en', enSlug)).docs).toMatchObject([{ id: created.id, title: enTitle, slug: enSlug }])
    expect((await read('de', deSlug)).docs).toMatchObject([{ id: created.id, title: deTitle, slug: deSlug }])
    const languagePaths = { de: `/posts/${deSlug}`, en: `/en/posts/${enSlug}`, 'x-default': `/posts/${deSlug}` }
    await expect(findPublicPostRoute(payload, deSlug, 'de')).resolves.toMatchObject({
      post: { id: created.id, title: deTitle },
      canonicalPath: languagePaths.de,
      languagePaths,
    })
    await expect(findPublicPostRoute(payload, enSlug, 'en')).resolves.toMatchObject({
      post: { id: created.id, title: enTitle },
      canonicalPath: languagePaths.en,
      languagePaths,
    })
  })

  it('shows the available category title on both public post locales and keeps the assignment', async () => {
    const category = await payload.create({
      collection: 'categories',
      locale: 'en',
      data: { title: `${slugPrefix} Aftercare`, slug: `${slugPrefix}-aftercare` },
      context: { disableRevalidate: true },
    })

    try {
      const de = buildPostData({
        title: `${slugPrefix} Nachsorge im Ausland`,
        categoryId: category.id,
        status: 'published',
      })
      const en = buildPostData({
        title: `${slugPrefix} Aftercare abroad`,
        status: 'published',
      })

      const post = await payload.create({
        collection: 'posts',
        locale: 'de',
        data: de,
        context: { disableRevalidate: true },
      })
      await payload.update({
        collection: 'posts',
        id: post.id,
        locale: 'en',
        publishSpecificLocale: 'en',
        data: { title: en.title, slug: en.slug, content: en.content, excerpt: en.excerpt, _status: 'published' },
        context: { disableRevalidate: true },
      })

      await expect(findPublicPostRoute(payload, de.slug, 'de')).resolves.toMatchObject({
        locale: 'de',
        post: {
          categories: [{ id: category.id }],
          categoryLabel: { title: `${slugPrefix} Aftercare`, lang: 'en' },
        },
      })
      await expect(findPublicPostRoute(payload, en.slug, 'en')).resolves.toMatchObject({
        locale: 'en',
        post: { categories: [{ id: category.id }], categoryLabel: { title: `${slugPrefix} Aftercare`, lang: 'en' } },
      })

      await payload.update({
        collection: 'categories',
        id: category.id,
        locale: 'de',
        data: { title: 'Nachsorge' },
        context: { disableRevalidate: true },
      })

      await expect(findPublicPostRoute(payload, de.slug, 'de')).resolves.toMatchObject({
        post: {
          categories: [{ id: category.id, slug: category.slug }],
          categoryLabel: { title: 'Nachsorge', lang: 'de' },
        },
      })
      await expect(
        findPublishedPostsPage(payload, {
          contentLocale: { locale: 'de' },
          where: { id: { equals: post.id } },
        }),
      ).resolves.toMatchObject({
        docs: [{ id: post.id, categoryLabel: { title: 'Nachsorge', lang: 'de' } }],
      })
    } finally {
      await payload.delete({ collection: 'categories', id: category.id, context: { disableRevalidate: true } })
    }
  })

  it('keeps the existing English canonical until the migrated article is published in German', async () => {
    const englishTitle = `${slugPrefix} Existing blog article`
    const legacySlug = slugify(englishTitle)
    const migrated = await payload.create({
      collection: 'posts',
      locale: 'en',
      data: {
        ...buildPostData({ title: englishTitle, status: 'published' }),
        legacyEnglishSlug: legacySlug,
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    try {
      const germanTitle = `${slugPrefix} Bestehender Blogartikel`
      const german = { ...buildPostData({ title: germanTitle }), generateSlug: false, slug: legacySlug }
      await payload.update({
        collection: 'posts',
        id: migrated.id,
        locale: 'de',
        fallbackLocale: false,
        data: german,
        draft: true,
        context: { disableRevalidate: true },
      })

      await expect(findPublicPostRoute(payload, legacySlug, 'de')).resolves.toMatchObject({
        locale: 'en',
        post: { id: migrated.id, title: englishTitle },
        canonicalPath: `/posts/${legacySlug}`,
      })
      await expect(findPublicPostRoute(payload, legacySlug, 'en')).resolves.toMatchObject({
        locale: 'en',
        post: { id: migrated.id, title: englishTitle },
        canonicalPath: `/posts/${legacySlug}`,
      })

      await payload.update({
        collection: 'posts',
        id: migrated.id,
        locale: 'de',
        publishSpecificLocale: 'de',
        fallbackLocale: false,
        data: { ...german, _status: 'published' },
        context: { disableRevalidate: true },
      })

      await expect(findPublicPostRoute(payload, legacySlug, 'de')).resolves.toMatchObject({
        locale: 'de',
        post: { id: migrated.id, title: germanTitle },
        canonicalPath: `/posts/${legacySlug}`,
      })
      await expect(findPublicPostRoute(payload, legacySlug, 'en')).resolves.toMatchObject({
        locale: 'en',
        post: { id: migrated.id, title: englishTitle },
        canonicalPath: `/en/posts/${legacySlug}`,
      })
    } finally {
      await payload.delete({
        collection: 'posts',
        id: migrated.id,
        overrideAccess: true,
        context: { disableRevalidate: true },
      })
    }
  })

  it('persists published versions of two posts sharing a category after fresh reads', async () => {
    const categoryId = await ensureCategory()

    for (const suffix of ['first', 'second']) {
      const title = `${slugPrefix} durable publication ${suffix}`
      const draft = await payload.create({
        collection: 'posts',
        data: buildPostData({ title, categoryId, includeMeta: true }),
        draft: true,
        context: { disableRevalidate: true },
      })

      await payload.update({
        collection: 'posts',
        id: draft.id,
        data: { _status: 'published' },
        draft: false,
        context: { disableRevalidate: true },
      })

      const published = await payload.findByID({ collection: 'posts', id: draft.id, depth: 0, draft: false })
      expect(published).toMatchObject({
        _status: 'published',
        title,
        categories: [categoryId],
        meta: { title: `${title} SEO title` },
      })
      const versions = await payload.findVersions({
        collection: 'posts',
        where: { and: [{ parent: { equals: draft.id } }, { 'version._status': { equals: 'published' } }] },
      })
      expect(versions.totalDocs).toBeGreaterThan(0)
      const publicPost = await findPostBySlug(payload, String(draft.slug), false)
      expect(publicPost?.id).toBe(draft.id)
    }
  })

  it('does not republish a withdrawn article when the demo import runs again', async () => {
    const data = buildPostData({ title: `${slugPrefix} withdrawn`, status: 'published' })
    const post = await payload.create({ collection: 'posts', locale: 'en', data, draft: false })
    const title = `${slugPrefix} private edits`
    await payload.update({
      collection: 'posts',
      id: post.id,
      locale: 'en',
      data: { title, _status: 'draft' },
      draft: false,
    })
    const visible = async () =>
      (
        await payload.find({
          collection: 'posts',
          locale: 'en',
          draft: false,
          fallbackLocale: false,
          overrideAccess: false,
          where: { id: { equals: post.id } },
        })
      ).totalDocs
    expect(await visible()).toBe(0)
    if (!post.stableId) throw new Error('Expected a stable Post ID')
    const load = vi
      .spyOn(seedFiles, 'loadSeedFile')
      .mockResolvedValueOnce([
        { stableId: post.stableId, title: { en: data.title }, slug: data.slug, _status: 'published' },
      ])
    try {
      const imported = await importCollection({
        payload,
        collection: 'posts',
        fileName: 'posts',
        kind: 'demo',
        resolvers: createStableIdResolvers(payload),
        localizedFields: ['title', 'content', 'excerpt', 'meta.title', 'meta.description'],
      })
      expect(imported.failures).toEqual([])
    } finally {
      load.mockRestore()
    }
    expect(await visible()).toBe(0)
    const stored = await payload.findByID({ collection: 'posts', id: post.id, locale: 'en', draft: true })
    expect(stored).toMatchObject({ title, _status: 'draft' })
  })

  it('includes a post in sitemap data only while published', async () => {
    const post = await payload.create({
      collection: 'posts',
      data: buildPostData({ title: `${slugPrefix} sitemap lifecycle` }),
      draft: true,
      context: { disableRevalidate: true },
    })
    const sitemapContainsPost = async () => (await findPostSitemapDocs(payload)).some((doc) => doc.slug === post.slug)

    expect(await sitemapContainsPost()).toBe(false)
    await payload.update({
      collection: 'posts',
      id: post.id,
      data: { _status: 'published' },
      draft: false,
      context: { disableRevalidate: true },
    })
    expect(await sitemapContainsPost()).toBe(true)
    await payload.update({
      collection: 'posts',
      id: post.id,
      data: { _status: 'draft' },
      draft: false,
      context: { disableRevalidate: true },
    })
    expect(await sitemapContainsPost()).toBe(false)
  })

  it('creates a draft post and generates slug from title', async () => {
    const title = `${slugPrefix} draft post`

    const created = await payload.create({
      collection: 'posts',
      data: buildPostData({ title, status: 'draft' }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    expect(created.title).toBe(title)
    expect(created.slug).toBe(slugify(title))
    expect(created._status).toBe('draft')
  })

  it('creates a post with tags, categories, and authors; populates authors on read', async () => {
    const title = `${slugPrefix} relationships`
    const tagId = await ensureTag()
    const categoryId = await ensureCategory()
    const author = await createAuthor(`${slugPrefix}-author`)

    const created = await payload.create({
      collection: 'posts',
      data: buildPostData({
        title,
        tagId,
        categoryId,
        authorId: author.platformStaffId,
        status: 'draft',
      }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const read = await payload.findByID({
      collection: 'posts',
      id: created.id,
      overrideAccess: true,
      depth: 0,
    })

    expect(read.tags).toContain(Number(tagId))
    expect(read.categories).toContain(Number(categoryId))
    expect(read.authors).toContain(Number(author.platformStaffId))
    expect(read.populatedAuthors?.[0]?.name).toBe(author.name)
  })

  it('keeps populated authors on related post cards returned by post detail queries', async () => {
    const author = await createAuthor(`${slugPrefix}-related-author`)

    const relatedPost = await payload.create({
      collection: 'posts',
      data: buildPostData({
        title: `${slugPrefix} related child`,
        authorId: author.platformStaffId,
        status: 'draft',
      }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const parentPost = await payload.create({
      collection: 'posts',
      data: {
        ...buildPostData({
          title: `${slugPrefix} related parent`,
          status: 'draft',
        }),
        relatedPosts: [Number(relatedPost.id)],
      },
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const read = await findPostBySlug(payload, String(parentPost.slug), true)

    const relatedDoc = read?.relatedPosts?.[0]

    expect(typeof relatedDoc).toBe('object')
    expect(relatedDoc && typeof relatedDoc === 'object' ? relatedDoc.populatedAuthors?.[0]?.name : undefined).toBe(
      author.name,
    )
  })

  it('keeps internal post links populated on detail queries', async () => {
    const linkedPost = await payload.create({
      collection: 'posts',
      data: buildPostData({
        title: `${slugPrefix} linked child`,
        status: 'draft',
      }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const parentPost = await payload.create({
      collection: 'posts',
      data: {
        ...buildPostData({
          title: `${slugPrefix} link parent`,
          status: 'draft',
        }),
        content: buildRichTextWithInternalPostLink({
          beforeText: 'Read ',
          linkText: 'this related article',
          postId: Number(linkedPost.id),
        }),
      },
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const read = await findPostBySlug(payload, String(parentPost.slug), true)

    const paragraph = read?.content?.root?.children?.[0]
    const linkNode =
      paragraph && typeof paragraph === 'object' && Array.isArray(paragraph.children)
        ? paragraph.children.find(
            (child): child is { fields?: { doc?: { value?: unknown } } } =>
              typeof child === 'object' && child !== null && 'type' in child && child.type === 'link',
          )
        : undefined

    expect(linkNode?.fields?.doc?.value).toEqual(
      expect.objectContaining({
        id: Number(linkedPost.id),
        slug: String(linkedPost.slug),
      }),
    )
  })

  it('allows setting and updating SEO fields', async () => {
    const title = `${slugPrefix} seo`

    const created = await payload.create({
      collection: 'posts',
      data: buildPostData({ title, includeMeta: true }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    expect(created.meta?.title).toBe(`${title} SEO title`)
    expect(created.meta?.description).toBe('SEO description for integration tests.')

    const updated = await payload.update({
      collection: 'posts',
      id: created.id,
      data: {
        meta: {
          title: `${title} updated`,
          description: 'Updated SEO description.',
        },
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    expect(updated.meta?.title).toBe(`${title} updated`)
    expect(updated.meta?.description).toBe('Updated SEO description.')
  })

  it('reads German post fields without filling missing SEO text from English', async () => {
    const title = `${slugPrefix} localized post`

    const created = await payload.create({
      collection: 'posts',
      locale: 'en',
      data: buildPostData({
        title,
        includeMeta: true,
        status: 'published',
      }),
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const germanContent = buildRichText('Deutscher Beitragsinhalt.')

    await payload.update({
      collection: 'posts',
      id: created.id,
      locale: 'de',
      fallbackLocale: false,
      data: {
        _status: 'published',
        generateSlug: false,
        slug: created.slug,
        title: `${title} de`,
        content: germanContent,
        excerpt: 'Kurzer deutscher Auszug.',
        meta: {
          title: `${title} SEO titel`,
        },
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const localizedPost = await findPostBySlug(payload, String(created.slug), false, {
      locale: 'de',
      fallbackLocale: 'en',
    })

    expect(localizedPost?.slug).toBe(created.slug)
    expect(localizedPost?.title).toBe(`${title} de`)
    expect(localizedPost?.content).toEqual(germanContent)
    expect(localizedPost?.excerpt).toBe('Kurzer deutscher Auszug.')
    expect(localizedPost?.meta?.title).toBe(`${title} SEO titel`)
    expect(localizedPost?.meta?.description).toBeFalsy()
  })

  it('stores demo seed rich text blocks per locale', async () => {
    const seedPost = demoPosts[0]
    if (!seedPost) {
      throw new Error('Expected at least one demo post seed record')
    }

    const title = `${slugPrefix} demo seed rich text`
    const slug = slugify(title)

    const created = await payload.create({
      collection: 'posts',
      locale: 'en',
      data: {
        stableId: `${slug}-stable`,
        title,
        slug,
        content: seedPost.content.en as PostCreateData['content'],
        excerpt: seedPost.excerpt.en,
        _status: 'published',
        meta: {
          title: seedPost.meta.title.en,
          description: seedPost.meta.description.en,
        },
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    await payload.update({
      collection: 'posts',
      id: created.id,
      locale: 'de',
      fallbackLocale: false,
      data: {
        _status: 'published',
        generateSlug: false,
        slug,
        title: `${title} de`,
        content: seedPost.content.de as PostCreateData['content'],
        excerpt: seedPost.excerpt.de,
        meta: {
          title: seedPost.meta.title.de,
          description: seedPost.meta.description.de,
        },
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const localizedPost = await findPostBySlug(payload, slug, false, {
      locale: 'de',
      fallbackLocale: 'en',
    })

    expect(localizedPost?.content).toEqual(seedPost.content.de)
    expect(JSON.stringify(localizedPost?.content)).toContain('"blockType":"banner"')
  })

  it('returns german localized values from published post list queries', async () => {
    const title = `${slugPrefix} localized post list`

    const created = await payload.create({
      collection: 'posts',
      data: buildPostData({
        title,
        includeMeta: true,
        status: 'published',
      }),
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    await payload.update({
      collection: 'posts',
      id: created.id,
      locale: 'de',
      data: {
        content: buildRichText('Deutscher Listeninhalt.'),
        title: `${title} de`,
        excerpt: 'Kurzer deutscher Listen-Auszug.',
        meta: {
          description: 'Deutsche SEO Beschreibung.',
        },
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const localizedList = await findPublishedPostsPage(payload, {
      contentLocale: {
        locale: 'de',
        fallbackLocale: 'en',
      },
      limit: 10,
      pagination: false,
      where: {
        slug: {
          equals: String(created.slug),
        },
      },
    })

    expect(localizedList.docs).toHaveLength(1)
    expect(localizedList.docs[0]?.title).toBe(`${title} de`)
    expect(localizedList.docs[0]?.excerpt).toBe('Kurzer deutscher Listen-Auszug.')
    expect(localizedList.docs[0]?.meta?.description).toBe('Deutsche SEO Beschreibung.')
  })

  it('publishes a post and auto-populates publishedAt when missing', async () => {
    const title = `${slugPrefix} publish`

    const created = await payload.create({
      collection: 'posts',
      data: buildPostData({ title, status: 'draft' }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const updated = await payload.update({
      collection: 'posts',
      id: created.id,
      data: {
        _status: 'published',
      },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    expect(updated._status).toBe('published')
    expect(updated.publishedAt).toBeTruthy()
  })

  it('publishes a scheduled post through the default Payload job runner and revalidates public content', async () => {
    const title = `${slugPrefix} scheduled publication`
    const draft = await payload.create({
      collection: 'posts',
      data: buildPostData({ title }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const input = { type: 'publish' as const, doc: { relationTo: 'posts' as const, value: draft.id } }
    const futureJob = await payload.jobs.queue({
      task: 'schedulePublish',
      input,
      waitUntil: new Date(Date.now() + 60_000),
    })

    vi.clearAllMocks()
    await payload.jobs.run({ queue: 'default', overrideAccess: true })
    expect(await findPostBySlug(payload, draft.slug, false)).toBeNull()
    expect(revalidatePath).not.toHaveBeenCalled()
    await payload.delete({ collection: 'payload-jobs', id: futureJob.id, overrideAccess: true })

    await payload.jobs.queue({
      task: 'schedulePublish',
      input,
      waitUntil: new Date(Date.now() - 60_000),
    })
    vi.clearAllMocks()
    await payload.jobs.run({ queue: 'default', overrideAccess: true })

    const publishedDocument = await payload.findByID({ collection: 'posts', id: draft.id, depth: 0 })
    const published = await findPostBySlug(payload, draft.slug, false)
    expect(publishedDocument._status).toBe('published')
    expect(published?.title).toBe(title)
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path)).toContain(`/posts/${draft.slug}`)
    expect(vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)).toContain('surface:sitemap:posts')
    expect(vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)).toContain('surface:posts-list')
  })

  it.each(['draft', 'trash'] as const)('permanently deletes a post with no authors from %s', async (state) => {
    const title = `${slugPrefix} delete from ${state}`
    const { id } = await payload.create({
      collection: 'posts',
      data: buildPostData({ title }),
      draft: true,
    })

    if (state === 'trash') {
      await payload.update({ collection: 'posts', id, data: { deletedAt: new Date().toISOString() } })
      await expect(payload.findByID({ collection: 'posts', id, disableErrors: true })).resolves.toBeNull()
      await expect(payload.findByID({ collection: 'posts', id, trash: true })).resolves.toMatchObject({
        id,
        deletedAt: expect.any(String),
      })

      const { platformStaffId } = await createAuthor(`${slugPrefix}-delete-operator`)
      const staff = await payload.findByID({ collection: 'platformStaff', id: platformStaffId })
      if (!staff.supabaseUserId || !staff.email) throw new Error('Expected a provisioned platform staff identity.')
      const identity = vi.spyOn(supabaseIdentity, 'extractSupabaseUserData').mockResolvedValueOnce({
        supabaseUserId: staff.supabaseUserId,
        userEmail: staff.email,
        userType: 'platform',
      })
      try {
        const url = new URL('/api/posts', 'https://payload-http-boundary.test')
        url.searchParams.set('trash', 'true')
        url.searchParams.set('where[and][0][id][equals]', String(id))
        url.searchParams.set('where[and][1][deletedAt][exists]', 'true')
        const response = await handleEndpoints({ config, request: new Request(url, { method: 'DELETE' }) })
        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({ docs: [{ id }], errors: [] })
      } finally {
        identity.mockRestore()
      }
    } else {
      await payload.delete({ collection: 'posts', id })
    }

    await expect(payload.findByID({ collection: 'posts', id, trash: true, disableErrors: true })).resolves.toBeNull()
  })

  it('allows public read for published posts but blocks unauthenticated create', async () => {
    const title = `${slugPrefix} public read`

    const created = await payload.create({
      collection: 'posts',
      data: buildPostData({ title, status: 'draft' }),
      draft: true,
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    await payload.update({
      collection: 'posts',
      id: created.id,
      data: { _status: 'published' },
      overrideAccess: true,
      context: { disableRevalidate: true },
    })

    const publicRead = await payload.find({
      collection: 'posts',
      where: { id: { equals: created.id } },
      overrideAccess: false,
    })

    expect(publicRead.docs).toHaveLength(1)
    expect(publicRead.docs[0]?.title).toBe(title)

    await expect(
      payload.create({
        collection: 'posts',
        data: buildPostData({ title: `${slugPrefix} should-fail`, status: 'draft' }),
        draft: true,
        overrideAccess: false,
        context: { disableRevalidate: true },
      } as Parameters<Payload['create']>[0]),
    ).rejects.toThrow()
  })
})
