import { getTranslations } from 'next-intl/server'

import type { UiCopyLocale } from '@/i18n/requestLocale'

export async function getPublicErrorCopy(locale: UiCopyLocale) {
  const t = await getTranslations({ locale, namespace: 'website.errors' })
  return {
    notFound: t('notFound'),
    home: t('home'),
    unexpected: t('unexpected'),
    retry: t('retry'),
    germanAvailable: t('germanAvailable'),
    readGerman: t('readGerman'),
    languageUnavailable: t('languageUnavailable'),
  }
}

export type PublicBoundaryCopy = Record<UiCopyLocale, { unexpected: string; retry: string }>

export async function getPublicBoundaryCopy(): Promise<PublicBoundaryCopy> {
  const [de, en] = await Promise.all([getPublicErrorCopy('de'), getPublicErrorCopy('en')])
  return {
    de: { unexpected: de.unexpected, retry: de.retry },
    en: { unexpected: en.unexpected, retry: en.retry },
  }
}
