import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { cache } from 'react'

import { findPageBySlug, findPublicPageRoute } from '@/utilities/content/serverData'
import { buildPagePath } from '@/utilities/cachePolicy'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { resolveDraftPayload } from './resolveDraftPayload'

const queryPage = cache(async (slug: string, locale: ContentLocale, draftPayload: Payload | null) => {
  if (!draftPayload) return findPublicPageRoute(await getPayload({ config: configPromise }), slug, locale)

  const page = await findPageBySlug(draftPayload, slug, true, { locale, fallbackLocale: false })
  return page ? { page, locale, canonicalPath: buildPagePath(slug, locale), languagePaths: undefined } : null
})

export function loadPublishedPageRoute(slug: string, locale: ContentLocale) {
  return queryPage(slug, locale, null)
}

export async function loadPageRoute(pathSegments: string[], previewLocale?: string | string[]) {
  const draftPayload = await resolveDraftPayload()
  const draft = draftPayload !== null
  const isEnglishPath = pathSegments[0] === 'en'
  const slugSegments = isEnglishPath ? pathSegments.slice(1) : pathSegments
  const locale =
    draft && (previewLocale === 'de' || previewLocale === 'en') ? previewLocale : isEnglishPath ? 'en' : 'de'
  const url = '/' + pathSegments.join('/')
  const route = await queryPage(slugSegments.join('/') || 'home', locale, draftPayload)
  return { route, draft, url }
}
