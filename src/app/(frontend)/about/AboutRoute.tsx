import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { AboutPage } from '@/components/templates/AboutPage/Component'
import { resolveEditorialLandingRoute } from '../_data/editorialLandingRoute'
import { getAiImageDisclosureDisplay } from '@/features/aiImageDisclosure/display'
import { loadAiImageDisclosureSettings } from '@/features/aiImageDisclosure/loadAiImageDisclosureSettings'
import { buildAboutPageCopy } from '@/features/uiCopy/aboutPage'
import { CONTACT_PATHS } from '@/i18n/contactPath'
import { ABOUT_PATHS, CLINIC_PARTNER_PATHS, publishedEditorialDestination } from '@/i18n/editorialLandingPaths'
import { informationalCopyHref } from '@/i18n/informationalCopyPaths'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { getEditorialLandingLanguages } from '@/utilities/landing/editorialLandingAvailability'
import { getAboutLandingContent } from '@/utilities/landing/landingPageContent'

export async function renderAboutPage(locale: ContentLocale, previewRoot?: string) {
  const route = await resolveEditorialLandingRoute('about', ABOUT_PATHS, locale, previewRoot)
  if (!route.available) return route.renderUnavailable()

  const [content, publishedPartners, t, aiImageDisclosureSettings] = await Promise.all([
    getAboutLandingContent(locale),
    getEditorialLandingLanguages('clinicPartners'),
    getTranslations({ locale, namespace: 'website.aboutPage' }),
    loadAiImageDisclosureSettings(locale, { live: Boolean(previewRoot) }),
  ])
  const partnerDestination = publishedEditorialDestination(CLINIC_PARTNER_PATHS, locale, publishedPartners)
  const copy = buildAboutPageCopy(
    t,
    locale,
    partnerDestination && {
      ...partnerDestination,
      href: informationalCopyHref(partnerDestination.href, previewRoot),
    },
    informationalCopyHref(CONTACT_PATHS[locale], previewRoot),
  )

  return (
    <>
      {route.switcher}
      <AboutPage
        hero={{
          ...content.hero,
          aiDisclosure: getAiImageDisclosureDisplay(
            content.hero.aiDisclosure,
            locale,
            aiImageDisclosureSettings,
            content.hero.aiDisclosureOnImage,
          ),
        }}
        why={content.why}
        team={content.team.map(({ aiDisclosure, aiDisclosureOnImage, ...member }) => ({
          ...member,
          aiDisclosure: getAiImageDisclosureDisplay(
            aiDisclosure,
            locale,
            aiImageDisclosureSettings,
            aiDisclosureOnImage,
          ),
        }))}
        transparency={content.transparency}
        copy={copy}
      />
    </>
  )
}

export async function aboutMetadata(locale: ContentLocale): Promise<Metadata> {
  const route = await resolveEditorialLandingRoute('about', ABOUT_PATHS, locale)
  return route.metadata(route.available ? (await getAboutLandingContent(locale)).metadata : undefined)
}
