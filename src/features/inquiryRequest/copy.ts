import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { createTranslator } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

function createInquiryTranslator(locale: UiCopyLocale) {
  return createTranslator({
    locale,
    messages: {
      inquiry: {
        options: locale === 'de' ? germanMessages.website.inquiry.options : englishMessages.website.inquiry.options,
        form: locale === 'de' ? germanMessages.website.inquiry.form : englishMessages.website.inquiry.form,
        feedback: locale === 'de' ? germanMessages.website.inquiry.feedback : englishMessages.website.inquiry.feedback,
        validation:
          locale === 'de' ? germanMessages.website.inquiry.validation : englishMessages.website.inquiry.validation,
      },
    },
    namespace: 'inquiry',
  })
}

const translators = {
  de: createInquiryTranslator('de'),
  en: createInquiryTranslator('en'),
}

export function getInquiryFormTranslator(locale: UiCopyLocale) {
  return translators[locale]
}
