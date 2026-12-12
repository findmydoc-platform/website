import { notFound } from 'next/navigation'
import type { Metadata } from 'next'

import { CmsTranslationUnavailable } from '../_components/CmsTranslationUnavailable'
import { LanguageSwitchRoute } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import { getPublicErrorCopy } from '@/features/uiCopy/publicErrors'
import { informationalCopyHref, informationalLanguageTargets } from '@/i18n/informationalCopyPaths'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { createSiteMetadata } from '@/utilities/generateMeta'
import { getEditorialLandingLanguages, type EditorialLanding } from '@/utilities/landing/editorialLandingAvailability'

export async function resolveEditorialLandingRoute(
  page: EditorialLanding,
  paths: Record<ContentLocale, string>,
  locale: ContentLocale,
  previewRoot?: string,
) {
  const available = await getEditorialLandingLanguages(page)
  const canonical = paths[locale]
  const notice = locale === 'en' && !available.en && available.de ? await getPublicErrorCopy('en') : null

  return {
    available: available[locale],
    renderUnavailable() {
      if (notice)
        return <CmsTranslationUnavailable germanPath={informationalCopyHref(paths.de, previewRoot)} copy={notice} />
      notFound()
    },
    switcher: (
      <LanguageSwitchRoute
        locale={locale}
        targets={informationalLanguageTargets(
          {
            de: available.de ? paths.de : undefined,
            en: available.en ? paths.en : undefined,
          },
          previewRoot,
        )}
      />
    ),
    metadata(metadata?: Metadata): Metadata {
      if (!available[locale]) {
        return {
          ...(notice ? { title: notice.germanAvailable } : {}),
          robots: { index: false, follow: false },
        }
      }

      return {
        ...createSiteMetadata({
          title: typeof metadata?.title === 'string' ? metadata.title : null,
          description: metadata?.description,
          path: canonical,
        }),
        alternates: {
          canonical,
          ...(available.de && available.en ? { languages: { ...paths, 'x-default': paths.de } } : {}),
        },
      }
    },
  }
}
