import germanMessages from '@findmydoc-platform/ui-copy/de.json' with { type: 'json' }
import englishMessages from '@findmydoc-platform/ui-copy/en.json' with { type: 'json' }
import { createTranslator } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

export function inquiryConsentText(locale: UiCopyLocale = 'en'): string {
  const messages = locale === 'de' ? germanMessages : englishMessages
  return createTranslator({ locale, messages, namespace: 'website.inquiry.form' })('consent')
}
