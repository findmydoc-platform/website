import { getTranslations } from 'next-intl/server'

import type { UiCopyLocale } from '@/i18n/requestLocale'

async function getLocaleCopy(locale: UiCopyLocale) {
  const [translate, errors] = await Promise.all([
    getTranslations({ locale, namespace: 'website.languageSwitch' }),
    getTranslations({ locale, namespace: 'website.errors' }),
  ])

  return {
    label: translate('label'),
    name: translate(locale === 'de' ? 'german' : 'english'),
    unavailable: errors('languageUnavailable'),
    confirmTitle: translate('confirmTitle'),
    confirmDescription: translate('confirmDescription'),
    stay: translate('stay'),
    confirmSwitch: translate(locale === 'de' ? 'switchToEnglish' : 'switchToGerman'),
    close: translate('close'),
  }
}

export async function getLanguageSwitcherCopy() {
  const [de, en] = await Promise.all([getLocaleCopy('de'), getLocaleCopy('en')])
  return { de, en }
}
