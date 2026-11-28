import { getInquiryTranslator } from '@/features/uiCopy/inquiry'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export function inquiryConsentText(locale: UiCopyLocale = 'en'): string {
  return getInquiryTranslator(locale)('form.consent')
}
