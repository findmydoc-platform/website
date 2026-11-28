import type { Metadata } from 'next'

import { AboutPage } from '@/components/templates/AboutPage/Component'
import { resolveEditorialLandingRoute } from '../_data/editorialLandingRoute'
import { getAboutPageCopy } from '@/features/uiCopy/aboutPage'
import { ABOUT_PATHS, CLINIC_PARTNER_PATHS, publishedEditorialDestination } from '@/i18n/editorialLandingPaths'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { getEditorialLandingLanguages } from '@/utilities/landing/editorialLandingAvailability'
import { getAboutLandingContent } from '@/utilities/landing/landingPageContent'

export async function renderAboutPage(locale: ContentLocale) {
  const route = await resolveEditorialLandingRoute('about', ABOUT_PATHS, locale)
  if (!route.available) return route.renderUnavailable()

  const [content, publishedPartners] = await Promise.all([
    getAboutLandingContent(locale),
    getEditorialLandingLanguages('clinicPartners'),
  ])
  const partnerDestination = publishedEditorialDestination(CLINIC_PARTNER_PATHS, locale, publishedPartners)

  return (
    <>
      {route.switcher}
      <AboutPage
        hero={content.hero}
        why={content.why}
        team={content.team}
        transparency={content.transparency}
        copy={getAboutPageCopy(locale, partnerDestination)}
      />
    </>
  )
}

export async function aboutMetadata(locale: ContentLocale): Promise<Metadata> {
  const route = await resolveEditorialLandingRoute('about', ABOUT_PATHS, locale)
  return route.metadata(route.available ? (await getAboutLandingContent(locale)).metadata : undefined)
}
