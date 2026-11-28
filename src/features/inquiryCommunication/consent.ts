import { getInquiryFormTranslator } from '@/features/inquiryRequest/copy'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export function inquiryConsentText(locale: UiCopyLocale = 'en'): string {
  return getInquiryFormTranslator(locale)('form.consent')
}
