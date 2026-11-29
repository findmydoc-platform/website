import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'
import { cache } from 'react'

import { getTemporaryLandingPageContent } from '@/features/temporaryLandingMode/content'
import type { TemporaryLandingLocale } from '@/features/temporaryLandingMode/i18n'
import { resolveHoldingLegalLinks } from '@/features/temporaryLandingMode/navigation'
import { buildCollectionTag } from '@/utilities/cachePolicy'
import { findPublishedPageSlugs } from '@/utilities/content/serverData/pages'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { MANAGED_LEGAL_PAGE_SLUGS } from '@/utilities/legalPages'

const navigationSlugs = [...MANAGED_LEGAL_PAGE_SLUGS, 'home']

export const getPublishedNavigationPageSlugs = cache(
  unstable_cache(
    async (locale: ContentLocale) => {
      const payload = await getPayload({ config: configPromise })
      return findPublishedPageSlugs(payload, navigationSlugs, locale)
    },
    ['public-navigation-page-slugs'],
    // The Pages publication planner invalidates this aggregate for every public rendition change.
    { tags: [buildCollectionTag('pages')] },
  ),
)

export const getHoldingLegalLinks = cache(async (locale: TemporaryLandingLocale) => {
  const [german, english] = await Promise.all([
    getPublishedNavigationPageSlugs('de'),
    getPublishedNavigationPageSlugs('en'),
  ])
  return resolveHoldingLegalLinks(getTemporaryLandingPageContent(locale).footerLinks, locale, german, english)
})

export async function getPublicHomeDestination(locale: ContentLocale, holding: boolean) {
  const englishHome = locale === 'en' && (holding || (await getPublishedNavigationPageSlugs('en')).includes('home'))
  return englishHome ? ({ href: '/en', hrefLang: 'en' } as const) : ({ href: '/', hrefLang: 'de' } as const)
}
