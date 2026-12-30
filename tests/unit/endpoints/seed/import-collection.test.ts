import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Payload } from 'payload'
import type { CollectionSlug } from 'payload'
import type { StableIdResolvers } from '@/endpoints/seed/utils/resolvers'

const mockLoadSeedFile = vi.hoisted(() => vi.fn())
const mockUpsertByStableId = vi.hoisted(() => vi.fn())

vi.mock('@/endpoints/seed/utils/load-json', () => ({
  loadSeedFile: mockLoadSeedFile,
}))

vi.mock('@/endpoints/seed/utils/upsert', () => ({
  upsertByStableId: mockUpsertByStableId,
}))

import { importCollection } from '@/endpoints/seed/utils/import-collection'

function makeResolvers(): StableIdResolvers {
  return {
    resolveIdByStableId: vi.fn(async (_collection: CollectionSlug, stableId: string) => `${stableId}-id`),
    resolveManyIdsByStableIds: vi.fn(async (_collection: CollectionSlug, stableIds: string[]) => ({
      ids: stableIds.map((id) => `${id}-id`),
      missing: [],
    })),
    resolveStableIdById: vi.fn(async () => 'cached-stable'),
    resolveManyStableIdsByIds: vi.fn(async () => ({ stableIds: ['cached-stable'], missing: [] })),
  }
}

function makePayload(overrides?: Partial<Payload>): Payload {
  return {
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    find: vi.fn(async () => ({ docs: [] })),
    ...(overrides ?? {}),
  } as unknown as Payload
}

describe('importCollection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpsertByStableId.mockResolvedValue({ created: true, updated: false })
  })

  it('maps single relations and upserts records', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', cityRef: 'city-1', name: 'Clinic' }])

    const outcome = await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'cityRef',
          targetField: 'address.city',
          collection: 'cities',
          required: true,
        },
      ],
      resolvers: makeResolvers(),
    })

    expect(mockUpsertByStableId).toHaveBeenCalledTimes(1)
    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.['address']).toEqual({ city: 'city-1-id' })
    expect(outcome.created).toBe(1)
    expect(outcome.warnings).toHaveLength(0)
    expect(outcome.failures).toHaveLength(0)
  })

  it('passes the configured upsert policy to stable-id upserts', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'media-1', name: 'Profile media' }])
    const upsertPolicy = {
      recreateUploadOnRelationDrift: ['user', 'createdBy'],
    }

    await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'userProfileMedia',
      fileName: 'userProfileMedia',
      resolvers: makeResolvers(),
      upsertPolicy,
    })

    expect(mockUpsertByStableId).toHaveBeenCalledWith(
      expect.anything(),
      'userProfileMedia',
      expect.objectContaining({ stableId: 'media-1' }),
      expect.objectContaining({ policy: upsertPolicy }),
    )
  })

  it('skips required relations when missing and records warnings', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', cityRef: null }])

    const outcome = await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'cityRef',
          targetField: 'address.city',
          collection: 'cities',
          required: true,
        },
      ],
      resolvers: makeResolvers(),
    })

    expect(mockUpsertByStableId).not.toHaveBeenCalled()
    expect(outcome.created).toBe(0)
    expect(outcome.warnings).toContainEqual(expect.stringMatching(/Missing cityRef/))
  })

  it('handles many-to-many mappings with partial missing references', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', tagRefs: ['tag-a', 'tag-missing'] }])

    const resolvers = makeResolvers()
    vi.spyOn(resolvers, 'resolveManyIdsByStableIds').mockResolvedValueOnce({
      ids: ['tag-a-id'],
      missing: ['tag-missing'],
    })

    const outcome = await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'tagRefs',
          targetField: 'tags',
          collection: 'tags',
          many: true,
        },
      ],
      resolvers,
    })

    expect(mockUpsertByStableId).toHaveBeenCalledTimes(1)
    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.tags).toEqual(['tag-a-id'])
    expect(outcome.warnings).toContainEqual(expect.stringMatching(/Missing tags/))
    expect(outcome.failures).toHaveLength(0)
  })

  it('creates deep nested objects when mapping dotted target paths', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', cityRef: 'city-1' }])

    await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'cityRef',
          targetField: 'address.location.city.id',
          collection: 'cities',
        },
      ],
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.address).toEqual({
      location: {
        city: {
          id: 'city-1-id',
        },
      },
    })
  })

  it('overwrites non-object intermediates when mapping nested values', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', cityRef: 'city-1', address: 'not-an-object' }])

    await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'cityRef',
          targetField: 'address.city',
          collection: 'cities',
        },
      ],
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.address).toEqual({ city: 'city-1-id' })
  })

  it('skips empty path segments when mapping dotted target paths', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', cityRef: 'city-1' }])

    await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'cityRef',
          targetField: 'address..city',
          collection: 'cities',
        },
      ],
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.address).toEqual({ city: 'city-1-id' })
  })

  it('does not throw when mapping an empty target path', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'r-1', cityRef: 'city-1' }])

    await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'clinics',
      fileName: 'clinics',
      mapping: [
        {
          sourceField: 'cityRef',
          targetField: '',
          collection: 'cities',
        },
      ],
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.cityRef).toBeUndefined()
    expect(payloadData && Object.prototype.hasOwnProperty.call(payloadData, '')).toBe(false)
  })

  it('maps review patient relations from patient stableIds', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'review-1', patientStableId: 'seed-patient-maya-kaya' }])

    const outcome = await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'reviews',
      fileName: 'reviews',
      mapping: [
        {
          sourceField: 'patientStableId',
          targetField: 'patient',
          collection: 'patients',
          required: true,
        },
      ],
      resolvers: makeResolvers(),
    })

    expect(mockUpsertByStableId).toHaveBeenCalledTimes(1)
    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.patient).toBe('seed-patient-maya-kaya-id')
    expect(outcome.warnings).toHaveLength(0)
  })

  it('skips required review patient relation when patient stableId cannot be resolved', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'review-1', patientStableId: 'unknown-patient' }])

    const resolvers = makeResolvers()
    vi.spyOn(resolvers, 'resolveIdByStableId').mockResolvedValue(null)

    const outcome = await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'reviews',
      fileName: 'reviews',
      mapping: [
        {
          sourceField: 'patientStableId',
          targetField: 'patient',
          collection: 'patients',
          required: true,
        },
      ],
      resolvers,
    })

    expect(mockUpsertByStableId).not.toHaveBeenCalled()
    expect(outcome.created).toBe(0)
    expect(outcome.warnings).toContainEqual(expect.stringMatching(/Missing patients/))
  })

  it('merges default data into each imported record', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([{ stableId: 'media-1', alt: 'Dental category image' }])

    await importCollection({
      payload: makePayload(),
      kind: 'baseline',
      collection: 'platformContentMedia',
      fileName: 'platformContentMedia',
      defaults: {
        createdBy: 42,
      },
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.createdBy).toBe(42)
    expect(payloadData?.alt).toBe('Dental category image')
  })

  it('preserves localized field objects for locale-aware seed records', async () => {
    const localizedContent = {
      en: {
        root: {
          type: 'root',
          children: [],
          direction: 'ltr',
          format: '',
          indent: 0,
          version: 1,
        },
      },
      de: {
        root: {
          type: 'root',
          children: [],
          direction: 'ltr',
          format: '',
          indent: 0,
          version: 1,
        },
      },
    }

    mockLoadSeedFile.mockResolvedValueOnce([
      {
        stableId: 'post-1',
        slug: 'localized-post',
        title: { en: 'English title', de: 'Deutscher Titel' },
        excerpt: { en: 'English excerpt', de: 'Deutscher Auszug' },
        content: localizedContent,
        meta: {
          title: { en: 'English SEO', de: 'Deutscher SEO' },
          description: { en: 'English description', de: 'Deutsche Beschreibung' },
        },
      },
    ])

    await importCollection({
      payload: makePayload(),
      kind: 'demo',
      collection: 'posts',
      fileName: 'posts',
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.title).toEqual({ en: 'English title', de: 'Deutscher Titel' })
    expect(payloadData?.excerpt).toEqual({ en: 'English excerpt', de: 'Deutscher Auszug' })
    expect(payloadData?.content).toEqual(localizedContent)
    expect(payloadData?.meta).toEqual({
      title: { en: 'English SEO', de: 'Deutscher SEO' },
      description: { en: 'English description', de: 'Deutsche Beschreibung' },
    })
  })

  it('writes the first translation in the seed source language even for a German request', async () => {
    const request = { locale: 'de' as const }
    const update = vi.fn(async () => ({ id: 'tag-1-id' }))
    mockLoadSeedFile.mockResolvedValueOnce([
      { stableId: 'tag-1', name: 'Shared', displayName: { de: 'Beispiel', en: 'Example' } },
    ])

    await importCollection({
      payload: makePayload({ update: update as unknown as Payload['update'] }),
      kind: 'baseline',
      collection: 'tags',
      fileName: 'tags',
      localizedFields: ['displayName'],
      resolvers: makeResolvers(),
      req: request,
    })

    expect(mockUpsertByStableId).toHaveBeenCalledWith(
      expect.anything(),
      'tags',
      expect.objectContaining({ displayName: 'Example' }),
      expect.objectContaining({ req: expect.objectContaining({ locale: 'en' }) }),
    )
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ locale: 'de', data: { displayName: 'Beispiel' } }))
    expect(request.locale).toBe('de')
  })

  it('fills only missing translations on a repeat import, including empty localized arrays', async () => {
    const qualifications = {
      en: [{ original: 'Surgeon', label: 'Surgeon' }],
      de: [{ original: 'Surgeon', label: 'Chirurg' }],
    }
    const edited = [{ original: 'Surgeon', label: 'Edited' }]
    const docs = [
      { stableId: 'doctor-1', qualificationTranslations: { en: edited, de: [] } },
      { stableId: 'doctor-2', qualificationTranslations: { de: edited } },
    ]
    const find = vi.fn(async () => ({ docs }))
    const update = vi.fn(async () => ({}))
    mockLoadSeedFile.mockResolvedValueOnce(
      docs.map(({ stableId }) => ({ stableId, qualificationTranslations: qualifications })),
    )

    await importCollection({
      payload: makePayload({
        find: find as unknown as Payload['find'],
        update: update as unknown as Payload['update'],
      }),
      kind: 'demo',
      collection: 'doctors',
      fileName: 'doctors',
      localizedFields: ['qualificationTranslations'],
      resolvers: makeResolvers(),
    })

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ locale: 'all', fallbackLocale: false, depth: 0 }))
    expect(mockUpsertByStableId.mock.calls.map((call) => call[2])).toEqual([
      { stableId: 'doctor-1' },
      { stableId: 'doctor-2', qualificationTranslations: qualifications.en },
    ])
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'doctor-1-id',
        locale: 'de',
        data: { qualificationTranslations: qualifications.de },
      }),
    )
  })

  it('does not replace edited medical sources or relationships when completing a treatment translation', async () => {
    const stableId = 'treatment-1'
    const description = { root: { children: [{ text: 'Original' }] } }
    const saved = {
      stableId,
      name: 'Edited treatment',
      description: { root: { children: [{ text: 'Edited source' }] } },
      medicalSpecialty: 18,
      tags: [8],
      displayName: { en: 'Edited treatment' },
    }
    const find = vi.fn().mockResolvedValue({ docs: [saved] })
    const update = vi.fn()
    mockLoadSeedFile.mockResolvedValueOnce([
      {
        stableId,
        name: 'Treatment',
        description,
        medicalSpecialtyStableId: 'original',
        tagsStableIds: [],
        displayName: { en: 'Treatment', de: 'Behandlung' },
        localizedDescription: { en: description, de: { root: { children: [{ text: 'Originaltext' }] } } },
      },
    ])
    const result = await importCollection({
      payload: makePayload({ find, update }),
      kind: 'baseline',
      collection: 'treatments',
      fileName: 'treatments',
      mapping: [
        {
          sourceField: 'medicalSpecialtyStableId',
          targetField: 'medicalSpecialty',
          collection: 'medical-specialties',
          required: true,
        },
        { sourceField: 'tagsStableIds', targetField: 'tags', collection: 'tags', many: true },
      ],
      localizedFields: ['displayName', 'localizedDescription'],
      resolvers: makeResolvers(),
    })
    expect(result.failures).toEqual([])
    expect(mockUpsertByStableId.mock.calls[0]?.[2]).toEqual({ stableId })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ locale: 'de', data: { displayName: 'Behandlung' } }))
  })

  it('keeps an editorially detached specialty at the root when filling a translation', async () => {
    const stableId = 'detached'
    const find = vi
      .fn()
      .mockResolvedValue({ docs: [{ stableId, displayName: { en: 'Topic' }, parentSpecialty: null }] })
    const update = vi.fn()
    mockLoadSeedFile.mockResolvedValueOnce([
      { stableId, displayName: { en: 'Topic', de: 'Thema' }, parentSpecialtyStableId: 'original' },
    ])
    const result = await importCollection({
      payload: makePayload({ find, update }),
      kind: 'baseline',
      collection: 'medical-specialties',
      fileName: 'medicalSpecialties',
      localizedFields: ['displayName'],
      mapping: [
        { sourceField: 'parentSpecialtyStableId', targetField: 'parentSpecialty', collection: 'medical-specialties' },
      ],
      resolvers: makeResolvers(),
    })
    expect(result.failures).toEqual([])
    expect(mockUpsertByStableId.mock.calls[0]?.[2]).toEqual({ stableId })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ locale: 'de', data: { displayName: 'Thema' } }))
  })

  it('restores trashed specialty parents before importing new children', async () => {
    const parent = { stableId: 'root', name: 'Root' }
    const child = { stableId: 'child', name: 'Child', parentSpecialtyStableId: parent.stableId }
    mockLoadSeedFile.mockResolvedValueOnce([parent, child])
    const find = vi.fn().mockResolvedValue({ docs: [{ ...parent, deletedAt: '2025-01-02T00:00:00Z' }] })
    await importCollection({
      payload: makePayload({ find }),
      kind: 'baseline',
      collection: 'medical-specialties',
      fileName: 'medicalSpecialties',
      localizedFields: ['displayName', 'localizedDescription'],
      mapping: [
        { sourceField: 'parentSpecialtyStableId', targetField: 'parentSpecialty', collection: 'medical-specialties' },
      ],
      resolvers: makeResolvers(),
    })
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ deletedAt: true }) }))
    expect(mockUpsertByStableId.mock.calls.map((call) => call[2].stableId)).toEqual(['root', 'child'])
  })

  it('keeps both published post addresses and excludes withdrawn posts from relation updates', async () => {
    const published = {
      stableId: 'published',
      title: { en: 'Title' },
      slug: { en: 'editorial', de: 'redaktion' },
      _status: { en: 'published', de: 'published' },
    }
    const draft = { ...published, stableId: 'withdrawn', _status: { en: 'published', de: 'draft' } }
    const find = vi.fn().mockResolvedValue({ docs: [published, draft] })
    const update = vi.fn()
    mockLoadSeedFile.mockResolvedValueOnce(
      [published, draft].map(({ stableId }) => ({
        stableId,
        title: { en: 'Title', de: 'Titel' },
        slug: 'fixture',
        _status: 'published',
      })),
    )
    const result = await importCollection({
      payload: makePayload({ find, update }),
      kind: 'demo',
      collection: 'posts',
      fileName: 'posts',
      localizedFields: ['title'],
      resolvers: makeResolvers(),
    })
    expect(result.failures).toEqual([])
    expect(mockUpsertByStableId).toHaveBeenCalledTimes(1)
    expect(mockUpsertByStableId.mock.calls[0]?.[2]).toMatchObject({ slug: 'editorial', generateSlug: false })
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        locale: 'de',
        data: expect.objectContaining({ slug: 'redaktion', generateSlug: false }),
      }),
    )
    expect(result.importedPostStableIds).toEqual(['published'])
  })

  it('publishes complete demo Post translations with their stable public slug', async () => {
    const englishContent = {
      root: {
        type: 'root',
        children: [],
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      },
    }
    const germanContent = {
      root: {
        type: 'root',
        children: [],
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      },
    }
    const update = vi.fn(async () => ({ id: 'post-1-id' }))

    mockLoadSeedFile.mockResolvedValueOnce([
      {
        stableId: 'post-1',
        slug: 'localized-post',
        _status: 'published',
        title: { en: 'English title', de: 'Deutscher Titel' },
        excerpt: { en: 'English excerpt', de: 'Deutscher Auszug' },
        content: { en: englishContent, de: germanContent },
        meta: {
          title: { en: 'English SEO', de: 'Deutscher SEO' },
          description: { en: 'English description', de: 'Deutsche Beschreibung' },
        },
      },
    ])

    await importCollection({
      payload: makePayload({ update: update as unknown as Payload['update'] }),
      kind: 'demo',
      collection: 'posts',
      fileName: 'posts',
      localizedFields: ['title', 'content', 'excerpt', 'meta.title', 'meta.description'],
      resolvers: makeResolvers(),
    })

    const payloadData = mockUpsertByStableId.mock.calls[0]?.[2] as Record<string, unknown> | undefined
    expect(payloadData?.title).toBe('English title')
    expect(payloadData?.excerpt).toBe('English excerpt')
    expect(payloadData?.content).toEqual(englishContent)
    expect(payloadData?.meta).toEqual({
      title: 'English SEO',
      description: 'English description',
    })

    expect(update).toHaveBeenCalledWith({
      collection: 'posts',
      id: 'post-1-id',
      locale: 'de',
      data: {
        _status: 'published',
        generateSlug: false,
        slug: 'localized-post',
        title: 'Deutscher Titel',
        excerpt: 'Deutscher Auszug',
        content: germanContent,
        meta: {
          title: 'Deutscher SEO',
          description: 'Deutsche Beschreibung',
        },
      },
      trash: true,
      overrideAccess: true,
      context: {
        disableRevalidate: true,
      },
      req: { context: {} },
    })
  })

  it('returns old and new post slugs for terminal cache invalidation', async () => {
    mockLoadSeedFile.mockResolvedValueOnce([
      {
        stableId: 'post-1',
        slug: 'new-editorial-post',
      },
    ])
    mockUpsertByStableId.mockResolvedValueOnce({
      created: false,
      updated: true,
      previousSlug: 'old-demo-post',
      nextSlug: 'new-editorial-post',
    })

    const onPrepared = vi.fn(async () => {
      expect(mockUpsertByStableId).not.toHaveBeenCalled()
    })
    const outcome = await importCollection({
      payload: makePayload({
        find: vi.fn(async () => ({ docs: [{ slug: 'old-demo-post' }] })) as unknown as Payload['find'],
      }),
      kind: 'demo',
      collection: 'posts',
      fileName: 'posts',
      resolvers: makeResolvers(),
      onPrepared,
    })

    expect(onPrepared).toHaveBeenCalledWith({
      affectedPostSlugs: ['new-editorial-post', 'old-demo-post'],
    })
    expect(outcome.affectedPostSlugs).toEqual(['new-editorial-post', 'old-demo-post'])
  })
})
