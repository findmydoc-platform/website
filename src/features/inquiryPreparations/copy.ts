import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { createTranslator } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

function createInquiryTranslator(locale: UiCopyLocale) {
  return createTranslator({
    locale,
    messages: {
      inquiry: {
        handoff: locale === 'de' ? germanMessages.website.inquiry.handoff : englishMessages.website.inquiry.handoff,
      },
    },
    namespace: 'inquiry',
  })
}

const translators = {
  de: createInquiryTranslator('de'),
  en: createInquiryTranslator('en'),
}

export function getInquiryHandoffTranslator(locale: UiCopyLocale) {
  return translators[locale]
}
