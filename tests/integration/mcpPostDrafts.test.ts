import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getPayload, type Payload } from 'payload'

import config from '@payload-config'
import { revalidatePath, revalidateTag } from 'next/cache'
import type { PayloadMcpApiKey, PlatformContentMedia, UserProfileMedia } from '@/payload-types'
import { findPostSitemapDocs, findPublishedPostsPage, findPublicPostRoute } from '@/utilities/content/serverData'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { buildRichText } from '../fixtures/richText'
import { testSlug } from '../fixtures/testSlug'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP Post drafts', () => {
  let payload: Payload
  let ownerId: number
  const authorName = { firstName: 'Emma', lastName: 'MCP Editor' }
  const staffIds: Array<number | string> = []
  const keys: number[] = []
  const posts: number[] = []
  const images: number[] = []
  const categories: number[] = []
  const tags: number[] = []
  const prefix = testSlug('mcpPostDrafts.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const owner = await createPlatformTestUser(payload, {
      ...authorName,
      emailPrefix: prefix,
      createdStaffIds: staffIds,
    })
    ownerId = owner.id
  })

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'posts', ids: posts },
      { collection: 'platformContentMedia', ids: images },
      { collection: 'categories', ids: categories },
      { collection: 'tags', ids: tags },
      { collection: 'payload-mcp-api-keys', ids: keys },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
    await payload.destroy()
  })

  async function createKey(
    postEditorial: PayloadMcpApiKey['postEditorial'],
    referenceData?: PayloadMcpApiKey['referenceData'],
  ) {
    const apiKey = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      data: { enableAPIKey: true, apiKey, user: ownerId, postEditorial, referenceData },
    })
    keys.push(key.id)
    return apiKey
  }

  function callTool(apiKey: string, name: string, args: Record<string, unknown>) {
    return sendMcpRequest(payload, apiKey, { method: 'tools/call', params: { name, arguments: args } })
  }

  async function resultOf(reply: ReturnType<typeof callTool>) {
    const { error, result } = await reply
    expect(error).toBeUndefined()
    expect(result?.isError, result?.content?.[0]?.text).not.toBe(true)
    if (!result?.structuredContent) throw new Error('Expected structured MCP content')
    return result.structuredContent
  }

  async function read(apiKey: string, id: number, locale: 'de' | 'en') {
    const data = await resultOf(callTool(apiKey, 'readPosts', { action: 'read', id, locale }))
    if (typeof data.revision !== 'string') throw new Error('Expected a draft revision')
    return { ...data, revision: data.revision }
  }

  async function createDraft(apiKey: string, data: Record<string, unknown>) {
    const created = await resultOf(callTool(apiKey, 'managePostDraft', { action: 'create', locale: 'de', data }))
    if (typeof created.id !== 'number') throw new Error('Expected a Post ID')
    posts.push(created.id)
    return { ...created, id: created.id }
  }

  async function editDraft(apiKey: string, id: number, locale: 'de' | 'en', data: Record<string, unknown>) {
    const { revision } = await read(apiKey, id, locale)
    return resultOf(
      callTool(apiKey, 'managePostDraft', { action: 'edit', id, locale, expectedRevision: revision, data }),
    )
  }

  function publish(apiKey: string, id: number, locale: 'de' | 'en', expectedRevision: string) {
    return resultOf(callTool(apiKey, 'publishPost', { id, locale, expectedRevision }))
  }

  it('advertises the draft create action without giving the key edit or publication access', async () => {
    const key = await createKey({ createDraft: true })
    const response = await sendMcpRequest(payload, key, { method: 'tools/list' })
    expect(response.result?.tools).toEqual([
      expect.objectContaining({
        name: 'managePostDraft',
        inputSchema: expect.objectContaining({
          required: ['action'],
          properties: expect.objectContaining({ action: { type: 'string', enum: ['create'] } }),
        }),
      }),
    ])
    await expect(
      callTool(key, 'managePostDraft', { action: 'edit', id: 1, locale: 'de', data: { title: 'Denied' } }),
    ).resolves.toMatchObject({ result: { isError: true, structuredContent: { code: 'forbidden' } } })
  })

  it('starts a German draft, finds it by title, and reads English without falling back to German', async () => {
    const key = await createKey({ createDraft: true, read: true })
    const title = `${prefix} Deutscher Artikel`
    const slug = `${prefix}-german`
    const content = buildRichText('Deutscher Inhalt')
    const { id } = await createDraft(key, { title, slug, content, excerpt: 'Kurze Zusammenfassung' })
    await expect(
      resultOf(callTool(key, 'readPosts', { action: 'search', query: title, locale: 'de' })),
    ).resolves.toMatchObject({ locale: 'de', items: [{ id, title, slug, status: 'draft' }] })
    await expect(read(key, id, 'de')).resolves.toMatchObject({
      id,
      locale: 'de',
      status: 'draft',
      data: { title, slug, content },
    })
    await expect(read(key, id, 'en')).resolves.toMatchObject({
      id,
      locale: 'en',
      status: 'missing_draft',
      data: { title: null },
    })
    await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toBeNull()
  })

  it('offers to prepare English after saving a German post that has no English draft', async () => {
    const createKeyOnly = await createKey({ createDraft: true })
    const editKeyOnly = await createKey({ editDraft: true })
    const readKey = await createKey({ read: true })
    const advisory = { code: 'missing_english_draft', locale: 'en', suggestedAction: 'prepare_english_draft' }

    const created = await createDraft(createKeyOnly, { title: 'Artikelentwurf ohne Übersetzung' })
    expect(created).toMatchObject({ status: 'draft', advisory })
    const { revision } = await read(readKey, created.id, 'de')
    await expect(
      resultOf(
        callTool(editKeyOnly, 'managePostDraft', {
          action: 'edit',
          id: created.id,
          locale: 'de',
          expectedRevision: revision,
          data: { title: 'Bearbeiteter deutscher Entwurf' },
        }),
      ),
    ).resolves.toMatchObject({ status: 'draft', advisory })
    const english = await read(readKey, created.id, 'en')
    expect(english).toMatchObject({ status: 'missing_draft', data: { title: null } })

    await resultOf(
      callTool(editKeyOnly, 'managePostDraft', {
        action: 'edit',
        id: created.id,
        locale: 'en',
        expectedRevision: english.revision,
        data: { title: 'English draft' },
      }),
    )
    const german = await read(readKey, created.id, 'de')
    const result = await resultOf(
      callTool(editKeyOnly, 'managePostDraft', {
        action: 'edit',
        id: created.id,
        locale: 'de',
        expectedRevision: german.revision,
        data: { title: 'Noch einmal bearbeiteter Entwurf' },
      }),
    )
    expect(result).not.toHaveProperty('advisory')
    expect(result).not.toHaveProperty('data')
  })

  it('checks both drafts before publishing each language to its public detail, list and sitemap', async () => {
    const key = await createKey({ read: true, createDraft: true, editDraft: true, publish: true })
    const de = {
      title: 'Deutscher Artikel zur Veröffentlichung',
      slug: `${prefix}-publish-de`,
      excerpt: 'Deutsche Zusammenfassung',
      content: buildRichText('Deutscher Entwurf'),
    }
    const en = {
      title: 'English article for publication',
      slug: `${prefix}-publish-en`,
      excerpt: 'English summary',
      content: buildRichText('English draft'),
    }
    const { id } = await createDraft(key, de)
    await editDraft(key, id, 'en', en)

    const publicList = (locale: 'de' | 'en') =>
      findPublishedPostsPage(payload, { contentLocale: { locale }, where: { id: { equals: id } } })
    const sitemap = async (locale: 'de' | 'en') =>
      (await findPostSitemapDocs(payload, locale)).filter((doc) => doc.id === id)
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()
    const deDraft = await read(key, id, 'de')
    const enDraft = await read(key, id, 'en')
    expect(deDraft).toMatchObject({ id, locale: 'de', status: 'draft', data: de })
    expect(enDraft).toMatchObject({ id, locale: 'en', status: 'draft', data: en })
    await expect(findPublicPostRoute(payload, de.slug, 'de')).resolves.toBeNull()
    await expect(findPublicPostRoute(payload, en.slug, 'en')).resolves.toBeNull()
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()

    await expect(publish(key, id, 'de', deDraft.revision)).resolves.toMatchObject({
      id,
      locale: 'de',
      status: 'published',
    })
    await expect(findPublicPostRoute(payload, de.slug, 'de')).resolves.toMatchObject({
      post: { id, ...de },
      canonicalPath: `/posts/${de.slug}`,
    })
    await expect(publicList('de')).resolves.toMatchObject({ docs: [{ id, title: de.title, slug: de.slug }] })
    await expect(sitemap('de')).resolves.toMatchObject([{ id, slug: de.slug }])
    await expect(findPublicPostRoute(payload, en.slug, 'en')).resolves.toBeNull()
    await expect(publicList('en')).resolves.toMatchObject({ docs: [] })
    await expect(sitemap('en')).resolves.toEqual([])
    await expect(
      payload.findByID({ collection: 'posts', id, locale: 'en', fallbackLocale: false, draft: true, depth: 0 }),
    ).resolves.toMatchObject({ ...en, _status: 'draft' })
    expect(vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)).toEqual(
      expect.arrayContaining(['surface:posts-list', 'surface:sitemap:posts']),
    )
    const paths = vi.mocked(revalidatePath).mock.calls.map(([path]) => path)
    expect(paths).toContain(`/posts/${de.slug}`)
    expect(paths).not.toContain(`/en/posts/${en.slug}`)

    vi.mocked(revalidatePath).mockClear()
    await expect(publish(key, id, 'en', enDraft.revision)).resolves.toMatchObject({
      id,
      locale: 'en',
      status: 'published',
    })
    await expect(findPublicPostRoute(payload, en.slug, 'en')).resolves.toMatchObject({
      post: { id, ...en },
      canonicalPath: `/en/posts/${en.slug}`,
    })
    await expect(publicList('en')).resolves.toMatchObject({ docs: [{ id, title: en.title, slug: en.slug }] })
    await expect(sitemap('en')).resolves.toMatchObject([{ id, slug: en.slug }])
    await expect(findPublicPostRoute(payload, de.slug, 'de')).resolves.toMatchObject({ post: { id, ...de } })
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path)).toContain(`/en/posts/${en.slug}`)
  })

  it('rejects unauthorized and stale publication, then publishes German alone when English is missing', async () => {
    const draftKey = await createKey({ read: true, createDraft: true, editDraft: true })
    const publishKey = await createKey({ publish: true })
    const slug = `${prefix}-publish-missing-english`
    const { id } = await createDraft(draftKey, {
      title: 'Artikel ohne Übersetzung',
      slug,
      excerpt: 'Deutsche Zusammenfassung',
      content: buildRichText('Deutscher Entwurf'),
    })
    const previous = await read(draftKey, id, 'de')
    expect(previous).toMatchObject({
      locale: 'de',
      status: 'draft',
      advisory: { code: 'missing_english_draft', locale: 'en', suggestedAction: 'prepare_english_draft' },
    })
    await expect(read(draftKey, id, 'en')).resolves.toMatchObject({ status: 'missing_draft' })
    for (const [key, args] of [
      [draftKey, { id, locale: 'de', expectedRevision: previous.revision }],
      [publishKey, { id, expectedRevision: previous.revision }],
      [publishKey, { id, locale: 'all', expectedRevision: previous.revision }],
      [publishKey, { id, locale: 'de' }],
    ] as const) {
      const response = await callTool(key, 'publishPost', args)
      expect(Boolean(response.error || response.result?.isError)).toBe(true)
    }
    await editDraft(draftKey, id, 'de', { title: 'Korrigierter deutscher Artikel' })
    await expect(
      callTool(publishKey, 'publishPost', { id, locale: 'de', expectedRevision: previous.revision }),
    ).resolves.toMatchObject({ result: { isError: true, structuredContent: { code: 'conflict' } } })
    await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toBeNull()
    const { revision: englishRevision } = await read(draftKey, id, 'en')
    await expect(publish(publishKey, id, 'en', englishRevision)).resolves.toMatchObject({ status: 'missing_draft' })
    await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toBeNull()
    const { revision } = await read(draftKey, id, 'de')
    await expect(publish(publishKey, id, 'de', revision)).resolves.toMatchObject({
      id,
      locale: 'de',
      status: 'published',
    })
    await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toMatchObject({
      post: { id, slug, title: 'Korrigierter deutscher Artikel' },
    })
    await expect(findPublicPostRoute(payload, slug, 'en')).resolves.toBeNull()
  })

  it('commits only one of two concurrent draft edits using the same revision', async () => {
    const key = await createKey({ read: true, createDraft: true, editDraft: true })
    const { id } = await createDraft(key, { title: 'Gemeinsamer Anfang' })
    const { revision } = await read(key, id, 'de')
    const hooks = payload.collections.posts.config.hooks.beforeChange
    let releaseEdits!: () => void
    const bothArrived = new Promise<void>((resolve) => {
      releaseEdits = resolve
    })
    let arrivals = 0
    hooks.push(async ({ originalDoc, req }) => {
      if (originalDoc?.id !== id || req.user?.id !== ownerId) return
      arrivals += 1
      if (arrivals === 2) releaseEdits()
      await bothArrived
    })
    const titles = ['Erster Entwurf', 'Zweiter Entwurf']
    const edits = Promise.allSettled(
      titles.map((title) =>
        callTool(key, 'managePostDraft', {
          action: 'edit',
          id,
          locale: 'de',
          expectedRevision: revision,
          data: { title },
        }),
      ),
    )
    let arrivalDeadline: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        bothArrived,
        new Promise<never>((_, reject) => {
          arrivalDeadline = setTimeout(
            () => reject(new Error('Both MCP edits must reach the native write hook')),
            10_000,
          )
        }),
      ])
      const responses = (await edits).map((edit) => {
        if (edit.status === 'rejected') throw edit.reason
        return edit.value
      })
      expect(arrivals).toBe(2)
      expect(responses.filter(({ result }) => result?.structuredContent?.status === 'draft')).toHaveLength(1)
      expect(responses.filter(({ result }) => result?.structuredContent?.code === 'conflict')).toHaveLength(1)
      const title = titles[responses.findIndex(({ result }) => result?.structuredContent?.status === 'draft')]
      await expect(read(key, id, 'de')).resolves.toMatchObject({ data: { title } })
    } finally {
      clearTimeout(arrivalDeadline)
      releaseEdits()
      await edits
      hooks.pop()
    }
  })

  it('does not save a draft after a nested Payload operation rolls back the owning request', async () => {
    const key = await createKey({ read: true, createDraft: true, editDraft: true })
    const { id } = await createDraft(key, { title: 'Original draft' })
    const { revision } = await read(key, id, 'de')
    const hooks = payload.collections.posts.config.hooks.afterRead
    let lookupError: unknown
    hooks.push(async ({ doc, req }) => {
      if (doc.id === id && req.transactionID) {
        try {
          await req.payload.findByID({ collection: 'posts', id: 2147483647, req })
        } catch (error) {
          lookupError = error
        }
      }
    })
    try {
      await expect(
        callTool(key, 'managePostDraft', {
          action: 'edit',
          id,
          locale: 'de',
          expectedRevision: revision,
          data: { title: 'Edit after rollback' },
        }),
      ).resolves.toMatchObject({ result: { isError: true, structuredContent: { code: 'write_indeterminate' } } })
    } finally {
      hooks.pop()
    }
    expect(lookupError).toMatchObject({ status: 404 })
    await expect(read(key, id, 'de')).resolves.toMatchObject({ data: { title: 'Original draft' }, revision })
  })

  it('edits and publishes a draft while its author retains a trashed avatar', async () => {
    const key = await createKey({ read: true, editDraft: true, publish: true })
    const author = await createPlatformTestUser(payload, {
      firstName: 'Alex',
      lastName: 'Author',
      emailPrefix: `${prefix}-trashed-avatar`,
      createdStaffIds: staffIds,
    })
    const user = { ...author, collection: 'platformStaff' as const }
    const avatar = await payload.create({
      collection: 'userProfileMedia',
      // The upload hook provides the generated storage path.
      data: { user: { relationTo: 'platformStaff', value: author.id } } as UserProfileMedia,
      file: createTinyPngFile(`${prefix}-author-avatar.png`),
      user,
      overrideAccess: false,
    })
    try {
      await payload.update({
        collection: 'platformStaff',
        id: author.id,
        data: { profileImage: avatar.id },
        user,
        overrideAccess: false,
      })
      const slug = `${prefix}-trashed-avatar`
      const { id } = await payload.create({
        collection: 'posts',
        locale: 'de',
        draft: true,
        data: {
          authors: [author.id],
          title: 'Post with an author avatar',
          slug,
          excerpt: 'Draft summary',
          content: buildRichText('Draft text'),
        },
      })
      posts.push(id)
      await payload.update({
        collection: 'userProfileMedia',
        id: avatar.id,
        data: { deletedAt: new Date().toISOString() },
        user,
        overrideAccess: false,
      })
      await expect(
        payload.findByID({ collection: 'platformStaff', id: author.id, depth: 0, select: { profileImage: true } }),
      ).resolves.toMatchObject({ profileImage: avatar.id })
      await expect(payload.findByID({ collection: 'userProfileMedia', id: avatar.id })).rejects.toMatchObject({
        status: 404,
      })

      await expect(editDraft(key, id, 'de', { title: 'Edited without an avatar' })).resolves.toMatchObject({
        status: 'draft',
      })
      const edited = await read(key, id, 'de')
      expect(edited).toMatchObject({ data: { title: 'Edited without an avatar', authors: [author.id] } })
      await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toBeNull()

      await expect(publish(key, id, 'de', edited.revision)).resolves.toMatchObject({ status: 'published' })
      await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toMatchObject({
        post: {
          title: 'Edited without an avatar',
          populatedAuthors: [{ id: String(author.id), name: 'Alex Author' }],
        },
      })
    } finally {
      await payload.delete({ collection: 'userProfileMedia', id: avatar.id, trash: true })
    }
  })

  it('reports an indeterminate edit when native version cleanup leaves the database transaction aborted', async () => {
    const key = await createKey({ read: true, createDraft: true, editDraft: true })
    const { id } = await createDraft(key, { title: 'Draft before version cleanup' })
    const { revision } = await read(key, id, 'de')
    const versions = payload.collections.posts.config.versions
    if (!versions) throw new Error('Expected native Post versions')
    const maxPerDoc = versions.maxPerDoc
    try {
      // The native cleanup query sends this offset to PostgreSQL, where it is too large for bigint.
      versions.maxPerDoc = Number.MAX_VALUE
      await expect(
        callTool(key, 'managePostDraft', {
          action: 'edit',
          id,
          locale: 'de',
          expectedRevision: revision,
          data: { title: 'Draft with failed version cleanup' },
        }),
      ).resolves.toMatchObject({ result: { isError: true, structuredContent: { code: 'write_indeterminate' } } })
    } finally {
      versions.maxPerDoc = maxPerDoc
    }
    await expect(read(key, id, 'de')).resolves.toMatchObject({
      revision,
      data: { title: 'Draft before version cleanup' },
    })
  })

  it('reports a lost commit response without replaying the committed edit', async () => {
    const key = await createKey({ read: true, createDraft: true, editDraft: true })
    const { id } = await createDraft(key, { title: 'Draft before a lost commit response' })
    const { revision } = await read(key, id, 'de')
    const nativeCommit = payload.db.commitTransaction.bind(payload.db)
    const commit = vi.spyOn(payload.db, 'commitTransaction').mockImplementationOnce(async (transactionID) => {
      await nativeCommit(transactionID)
      throw new Error('Synthetic lost Post commit response')
    })
    try {
      await expect(
        callTool(key, 'managePostDraft', {
          action: 'edit',
          id,
          locale: 'de',
          expectedRevision: revision,
          data: { title: 'Durable draft after a lost response' },
        }),
      ).resolves.toMatchObject({ result: { isError: true, structuredContent: { code: 'write_indeterminate' } } })
      expect(commit).toHaveBeenCalledTimes(1)
    } finally {
      commit.mockRestore()
    }
    await expect(read(key, id, 'de')).resolves.toMatchObject({
      status: 'draft',
      data: { title: 'Durable draft after a lost response' },
    })
  })

  it('rejects MCP publication when a native Payload draft save wins after the revision check', async () => {
    const key = await createKey({ read: true, createDraft: true, publish: true })
    const slug = `${prefix}-native-draft-wins`
    const { id } = await createDraft(key, {
      title: 'Draft previewed in MCP',
      slug,
      excerpt: 'Draft summary',
      content: buildRichText('Draft text'),
    })
    const { revision } = await read(key, id, 'de')
    const hooks = payload.collections.posts.config.hooks.beforeChange
    hooks.push(async ({ originalDoc, req }) => {
      if (originalDoc?.id === id && req.user?.id === ownerId) {
        await payload.update({
          collection: 'posts',
          id,
          locale: 'de',
          draft: true,
          data: { title: 'Native editor saved a new draft' },
        })
      }
    })
    try {
      await expect(
        callTool(key, 'publishPost', { id, locale: 'de', expectedRevision: revision }),
      ).resolves.toMatchObject({
        result: { isError: true, structuredContent: { code: 'conflict' } },
      })
    } finally {
      hooks.pop()
    }
    await expect(read(key, id, 'de')).resolves.toMatchObject({
      status: 'draft',
      data: { title: 'Native editor saved a new draft' },
    })
    await expect(findPublicPostRoute(payload, slug, 'de')).resolves.toBeNull()
  })

  it('reports a native validation failure in one language and keeps the successful publication', async () => {
    const key = await createKey({ read: true, createDraft: true, editDraft: true, publish: true })
    const deSlug = `${prefix}-complete`
    const enSlug = `${prefix}-incomplete`
    const { id } = await createDraft(key, {
      title: 'Vollständiger deutscher Artikel',
      slug: deSlug,
      excerpt: 'Deutsche Zusammenfassung',
      content: buildRichText('Deutscher Entwurf'),
    })
    await editDraft(key, id, 'en', { title: 'Incomplete article', slug: enSlug })
    const [de, en] = await Promise.all([read(key, id, 'de'), read(key, id, 'en')])
    expect(de).toMatchObject({ status: 'draft' })
    expect(en).toMatchObject({ status: 'draft' })
    await expect(publish(key, id, 'de', de.revision)).resolves.toMatchObject({ status: 'published' })
    await expect(
      callTool(key, 'publishPost', { id, locale: 'en', expectedRevision: en.revision }),
    ).resolves.toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    await expect(findPublicPostRoute(payload, deSlug, 'de')).resolves.toMatchObject({ post: { id, slug: deSlug } })
    await expect(findPublicPostRoute(payload, enSlug, 'en')).resolves.toBeNull()
    await expect(read(key, id, 'en')).resolves.toMatchObject({ status: 'draft' })
  })

  it('adds English on the same Post and keeps German draft content and the previous public German version', async () => {
    const key = await createKey({ read: true, editDraft: true })
    const germanSlug = `${prefix}-previous-german`
    const germanTitle = 'Veröffentlichter Artikel'
    const german = await payload.create({
      collection: 'posts',
      data: {
        title: germanTitle,
        slug: germanSlug,
        excerpt: 'Veröffentlichte Zusammenfassung',
        content: buildRichText('Veröffentlichter Text'),
        _status: 'published',
      },
      locale: 'de',
      context: { disableRevalidate: true },
    })
    posts.push(german.id)
    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()

    const revisedTitle = 'Deutscher Entwurf'
    await expect(editDraft(key, german.id, 'de', { title: revisedTitle })).resolves.toMatchObject({
      id: german.id,
      locale: 'de',
      status: 'draft',
    })

    const english = {
      title: 'English draft',
      slug: `${prefix}-english`,
      excerpt: 'English summary',
      content: buildRichText('English text'),
    }
    await expect(editDraft(key, german.id, 'en', english)).resolves.toMatchObject({
      id: german.id,
      locale: 'en',
      status: 'draft',
    })

    const revisedSummary = 'Neue Zusammenfassung'
    await expect(editDraft(key, german.id, 'de', { excerpt: revisedSummary })).resolves.toMatchObject({
      id: german.id,
      locale: 'de',
      status: 'draft',
    })

    const readDraft = (locale: 'de' | 'en') =>
      payload.findByID({ collection: 'posts', id: german.id, locale, fallbackLocale: false, draft: true, depth: 0 })
    await expect(readDraft('de')).resolves.toMatchObject({
      title: revisedTitle,
      excerpt: revisedSummary,
      content: german.content,
      slug: germanSlug,
      _status: 'draft',
    })
    await expect(readDraft('en')).resolves.toMatchObject({ ...english, _status: 'draft' })
    await expect(findPublicPostRoute(payload, germanSlug, 'de')).resolves.toMatchObject({
      post: { id: german.id, title: germanTitle, excerpt: german.excerpt },
    })
    await expect(findPublicPostRoute(payload, english.slug, 'en')).resolves.toBeNull()
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('attaches accessible existing references without granting permission to change them', async () => {
    const key = await createKey(
      { read: true, createDraft: true, editDraft: true },
      {
        categories: true,
        tags: true,
        editorialImages: true,
        authors: true,
      },
    )
    const fixture = { context: { disableRevalidate: true } }
    const category = await payload.create({
      ...fixture,
      collection: 'categories',
      data: { title: 'Outline', slug: `${prefix}-outline` },
      locale: 'de',
    })
    categories.push(category.id)
    const tag = await payload.create({
      ...fixture,
      collection: 'tags',
      data: { name: 'Advice', slug: `${prefix}-advice` },
    })
    tags.push(tag.id)
    const image = await payload.create({
      ...fixture,
      collection: 'platformContentMedia',
      data: { alt: 'Waiting room', createdBy: ownerId } as PlatformContentMedia,
      file: createTinyPngFile(`${prefix}-waiting-room.png`),
    })
    images.push(image.id)

    const search = (action: string, args: Record<string, unknown>) =>
      resultOf(callTool(key, 'searchReferenceData', { action, ...args }))
    await expect(search('categories', { locale: 'de', id: category.id })).resolves.toMatchObject({
      items: [{ id: category.id, label: 'Outline' }],
    })
    await expect(search('tags', { id: tag.id })).resolves.toMatchObject({ items: [{ id: tag.id, label: 'Advice' }] })
    const foundImages = await search('editorialImages', { id: image.id })
    expect(foundImages.items).toEqual([{ id: image.id, label: expect.any(String), alt: 'Waiting room' }])
    const authors = await search('authors', { query: 'Emma MCP Editor' })
    expect(authors.items).toEqual([{ id: ownerId, displayName: 'Emma MCP Editor' }])
    await expect(search('authors', { query: '@' })).resolves.toMatchObject({ items: [] })
    await expect(callTool(key, 'searchReferenceData', { action: 'authors' })).resolves.toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    const authorOnly = await createKey({}, { authors: true })
    const authorTools = await sendMcpRequest(payload, authorOnly, { method: 'tools/list' })
    expect(authorTools.result?.tools).toEqual([
      expect.objectContaining({
        name: 'searchReferenceData',
        inputSchema: expect.objectContaining({
          properties: expect.objectContaining({ action: { enum: ['authors'], type: 'string' } }),
        }),
      }),
    ])
    await expect(callTool(authorOnly, 'searchReferenceData', { action: 'tags', id: tag.id })).resolves.toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })
    const draftOnly = await createKey({ editDraft: true })
    expect((await callTool(draftOnly, 'searchReferenceData', { action: 'authors', id: ownerId })).result?.isError).toBe(
      true,
    )

    const de = await createDraft(key, {
      title: 'Mit bestehenden Referenzen',
      slug: `${prefix}-attachments`,
      heroImage: image.id,
      categories: [category.id],
      tags: [tag.id],
      authors: [ownerId],
    })
    const en = await editDraft(key, de.id, 'en', { title: 'With existing references' })
    expect(en.id).toBe(de.id)

    await expect(
      payload.findByID({ collection: 'posts', id: de.id, locale: 'en', draft: true, fallbackLocale: false, depth: 0 }),
    ).resolves.toMatchObject({
      title: 'With existing references',
      heroImage: image.id,
      categories: [category.id],
      tags: [tag.id],
      authors: [ownerId],
    })
  })

  it('rejects an English-first draft, publication controls and unavailable attachments', async () => {
    const key = await createKey({ createDraft: true })
    const slug = `${prefix}-invalid`
    const data = { title: 'Test article', slug }
    for (const args of [
      { locale: 'en', data },
      { locale: 'de', data: { ...data, _status: 'published' } },
      { locale: 'de', data: { ...data, heroImage: 2147483647 } },
    ]) {
      const response = await callTool(key, 'managePostDraft', { action: 'create', ...args })
      expect(Boolean(response.error || response.result?.isError)).toBe(true)
    }
    const result = await payload.find({
      collection: 'posts',
      draft: true,
      locale: 'all',
      fallbackLocale: false,
      where: { slug: { equals: slug } },
    })
    expect(result.docs).toEqual([])
  })
})
