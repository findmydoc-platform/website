import type { PatientInquiryListItemDTO } from '@/features/inquiryCommunication/contracts'
import {
  inquiryPreferredContactWindowOptions,
  inquiryTreatmentTimelineOptions,
} from '@/features/inquiryRequest/options'
import type { InquiryTranslator } from '@/features/uiCopy/inquiry'
import type { UiCopyLocale } from '@/i18n/requestLocale'

const requestOptions = [...inquiryPreferredContactWindowOptions, ...inquiryTreatmentTimelineOptions]

export function requestOptionLabel(t: InquiryTranslator, value: string): string {
  const option = requestOptions.find((item) => item.value === value)
  return option ? t(`inbox.options.${option.value}`) : value
}

export function patientInquiryClinicName(t: InquiryTranslator, item: PatientInquiryListItemDTO): string {
  return item.clinic.displayName ?? t('inbox.unavailableClinicName')
}

export function patientInquiryInterestLabel(
  t: InquiryTranslator,
  locale: UiCopyLocale,
  item: PatientInquiryListItemDTO,
): string {
  const interest = item.patientPresentation?.interest
  if (!interest) return item.interest.label
  if (interest.kind === 'treatment') return interest.labels[locale]
  return interest.kind === 'consultation'
    ? t('inbox.interest.consultation', { name: interest.doctorName })
    : t('inbox.interest.general')
}

export function patientInquiryPreview(t: InquiryTranslator, item: PatientInquiryListItemDTO): string {
  const notice = item.patientPresentation?.previewNotice
  return notice ? t(`inbox.preview.${notice}`) : item.preview
}
