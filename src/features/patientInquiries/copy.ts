import type { PatientInquiryListItemDTO } from '@/features/inquiryCommunication/contracts'
import {
  inquiryPreferredContactWindowOptions,
  inquiryTreatmentTimelineOptions,
} from '@/features/inquiryRequest/options'
import { getInquiryTranslator } from '@/features/uiCopy/inquiry'
import type { UiCopyLocale } from '@/i18n/requestLocale'

const requestOptions = [...inquiryPreferredContactWindowOptions, ...inquiryTreatmentTimelineOptions]

export function requestOptionLabel(locale: UiCopyLocale, value: string): string {
  const option = requestOptions.find((item) => item.value === value)
  return option ? getInquiryTranslator(locale)(`inbox.options.${option.value}`) : value
}

const unavailableClinicName: Record<UiCopyLocale, string> = {
  de: 'Klinik nicht verfügbar',
  en: 'Clinic unavailable',
}

export function patientInquiryClinicName(locale: UiCopyLocale, item: PatientInquiryListItemDTO): string {
  return item.clinic.displayName ?? unavailableClinicName[locale]
}

export function patientInquiryInterestLabel(locale: UiCopyLocale, item: PatientInquiryListItemDTO): string {
  const interest = item.patientPresentation?.interest
  if (!interest) return item.interest.label
  if (interest.kind === 'treatment') return interest.labels[locale]
  const t = getInquiryTranslator(locale)
  return interest.kind === 'consultation'
    ? t('inbox.interest.consultation', { name: interest.doctorName })
    : t('inbox.interest.general')
}

export function patientInquiryPreview(locale: UiCopyLocale, item: PatientInquiryListItemDTO): string {
  const notice = item.patientPresentation?.previewNotice
  return notice ? getInquiryTranslator(locale)(`inbox.preview.${notice}`) : item.preview
}
