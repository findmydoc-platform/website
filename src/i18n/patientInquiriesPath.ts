import type { UiCopyLocale } from './requestLocale'

export const PATIENT_INQUIRIES_PATHS = {
  de: '/patient/inquiries',
  en: '/en/patient/inquiries',
} as const

export function patientInquiriesPath(locale: UiCopyLocale, inquiryId?: string): string {
  const base = PATIENT_INQUIRIES_PATHS[locale]
  return inquiryId ? `${base}/${encodeURIComponent(inquiryId)}` : base
}

export function patientInquiriesLocaleFromPath(pathname: string): UiCopyLocale | null {
  if (/^\/en\/patient\/inquiries(?:\/[^/]+)?\/?$/.test(pathname)) return 'en'
  if (/^\/patient\/inquiries(?:\/[^/]+)?\/?$/.test(pathname)) return 'de'
  return null
}
