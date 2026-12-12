import { createTranslator } from 'next-intl'

import { packagedMessages } from '@/i18n/packagedMessages'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export function packagedPublicErrors(locale: UiCopyLocale) {
  return createTranslator({ locale, messages: packagedMessages(locale), namespace: 'website.errors' })
}
