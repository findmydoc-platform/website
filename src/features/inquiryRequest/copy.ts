import { createTranslator, type Messages } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

export type InquiryFormMessages = Pick<Messages['website']['inquiry'], 'options' | 'form' | 'feedback' | 'validation'>

export function createInquiryFormTranslator(locale: UiCopyLocale, inquiry: InquiryFormMessages) {
  return createTranslator({ locale, messages: { inquiry }, namespace: 'inquiry' })
}

export function createInquiryFormFeedback(locale: UiCopyLocale, messages: InquiryFormMessages) {
  const t = createInquiryFormTranslator(locale, messages)
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' })
  return {
    pairUnavailable: t('validation.pairUnavailable'),
    selection: t('validation.selection'),
    doctorUnavailable: t('validation.doctorUnavailable'),
    treatmentUnavailable: t('validation.treatmentUnavailable'),
    saved: (expiresAt: string) => t('feedback.saved', { expiresAt: date.format(new Date(expiresAt)) }),
    sent: t('feedback.sent'),
    unsupportedBrowser: t('feedback.unsupportedBrowser'),
    unconfirmedSave: t('feedback.unconfirmedSave'),
    unconfirmedSend: t('feedback.unconfirmedSend'),
    failed: t('feedback.failed'),
  }
}

export type InquiryFormFeedback = ReturnType<typeof createInquiryFormFeedback>
