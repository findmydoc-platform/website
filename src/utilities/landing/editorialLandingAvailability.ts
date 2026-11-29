import { getPayload, type Payload } from 'payload'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import config from '@payload-config'
import { buildCollectionTag, buildGlobalTag } from '@/utilities/cachePolicy'
import type { ContentLocale } from '@/utilities/contentLocalization'

const EDITORIAL_LANDING_GLOBALS = {
  about: 'aboutLanding',
  clinicPartners: 'partnerLanding',
} as const

export type EditorialLanding = keyof typeof EDITORIAL_LANDING_GLOBALS

export async function findPublishedEditorialLanding<Page extends EditorialLanding>(
  payload: Payload,
  page: Page,
  locale: ContentLocale,
  depth = 0,
) {
  // The global and its versions are staff-only in Payload. Public routes read the
  // selected locale's persisted document and never consult drafts or fallback.
  const doc = await payload.findGlobal({
    slug: EDITORIAL_LANDING_GLOBALS[page],
    locale,
    fallbackLocale: false,
    draft: false,
    overrideAccess: true,
    depth,
  })
  return doc._status === 'published' ? doc : null
}

export const getPublishedEditorialLanding = cache(
  async <Page extends EditorialLanding>(page: Page, locale: ContentLocale, depth = 0) => {
    const globalTag = buildGlobalTag(EDITORIAL_LANDING_GLOBALS[page])
    return unstable_cache(
      async () => findPublishedEditorialLanding(await getPayload({ config }), page, locale, depth),
      ['published-editorial-landing', page, locale, String(depth)],
      {
        tags: depth > 0 ? [globalTag, buildCollectionTag('pages'), buildCollectionTag('posts')] : [globalTag],
      },
    )()
  },
)

export async function getEditorialLandingLanguages(page: EditorialLanding) {
  const [de, en] = await Promise.all([
    getPublishedEditorialLanding(page, 'de'),
    getPublishedEditorialLanding(page, 'en'),
  ])
  return { de: Boolean(de), en: Boolean(en) }
}
