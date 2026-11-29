import { getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { runBaselineSeeds } from '@/endpoints/seed/baseline'
import { importGlobals } from '@/endpoints/seed/utils/import-globals'
import { findPublicPageRoute } from '@/utilities/content/serverData/pages'
import { ensureBaseline } from '../fixtures/ensureBaseline'

describe('Full patient home baseline', () => {
  let payload: Payload

  beforeAll(async () => {
    payload = await getPayload({ config })
    if (process.env.INTEGRATION_BASELINE_COPY === '1') {
      await ensureBaseline(payload)
    } else {
      expect((await runBaselineSeeds(payload)).failures).toEqual([])
    }
  }, 120_000)

  it('provisions publicly readable German and English routes on the same page', async () => {
    const [german, english] = await Promise.all([
      findPublicPageRoute(payload, 'home', 'de'),
      findPublicPageRoute(payload, 'home', 'en'),
    ])

    const languagePaths = { de: '/', en: '/en', 'x-default': '/' }
    expect(german).toMatchObject({ locale: 'de', canonicalPath: '/', languagePaths })
    expect(english).toMatchObject({ locale: 'en', canonicalPath: '/en', languagePaths })
    expect(german?.page.id).toBe(english?.page.id)
    expect(german?.page.title).toMatch(/\S/)
    expect(english?.page.title).toMatch(/\S/)
    expect(german?.page.title).not.toBe(english?.page.title)
  })
  it('preserves an edited German entry and an unpublished English draft on a seed replay', async () => {
    const german = await findPublicPageRoute(payload, 'home', 'de')
    const english = await findPublicPageRoute(payload, 'home', 'en')
    if (!german || !english) throw new Error('Expected both baseline renditions')

    const page = {
      collection: 'pages' as const,
      id: german.page.id,
      fallbackLocale: false as const,
      context: { disableRevalidate: true },
    }
    const editedTitle = 'Synthetic German editorial title'
    const draftedTitle = 'Synthetic English draft title'

    try {
      await payload.update({ ...page, locale: 'de', data: { title: editedTitle } })
      await payload.update({ ...page, locale: 'en', data: { _status: 'draft' } })
      await payload.update({ ...page, locale: 'en', draft: true, data: { title: draftedTitle } })

      expect((await importGlobals(payload)).failures).toEqual([])

      expect(await findPublicPageRoute(payload, 'home', 'de')).toMatchObject({
        canonicalPath: '/',
        page: { id: page.id, title: editedTitle },
      })
      expect(await findPublicPageRoute(payload, 'home', 'en')).toBeNull()
      expect(await payload.findByID({ ...page, locale: 'en', draft: true })).toMatchObject({
        title: draftedTitle,
        _status: 'draft',
      })
    } finally {
      await payload.update({ ...page, locale: 'de', data: { title: german.page.title } })
      await payload.update({
        ...page,
        locale: 'en',
        data: { title: english.page.title, _status: 'published' },
        publishSpecificLocale: 'en',
      })
    }
  })
  it('does not recreate a home that editors renamed in both languages', async () => {
    const original = await findPublicPageRoute(payload, 'home', 'de')
    if (!original) throw new Error('Expected the baseline home before renaming it')

    const page = {
      collection: 'pages' as const,
      id: original.page.id,
      fallbackLocale: false as const,
      context: { disableRevalidate: true },
    }
    const renamed = { de: 'synthetic-renamed-home-de', en: 'synthetic-renamed-home-en' } as const

    try {
      for (const locale of ['de', 'en'] as const) {
        await payload.update({ ...page, locale, data: { slug: renamed[locale], generateSlug: false } })
      }

      expect((await importGlobals(payload)).failures).toEqual([])

      for (const locale of ['de', 'en'] as const) {
        expect(await findPublicPageRoute(payload, 'home', locale)).toBeNull()
        expect(await findPublicPageRoute(payload, renamed[locale], locale)).toMatchObject({ page: { id: page.id } })
      }
    } finally {
      for (const locale of ['de', 'en'] as const) {
        await payload.update({ ...page, locale, data: { slug: 'home', generateSlug: false } })
      }
    }
  })
})
