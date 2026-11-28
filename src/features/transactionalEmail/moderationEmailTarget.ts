import { getClinicDashboardOrigin } from '@/auth/utilities/clinicDashboardOrigin'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { TransactionalEmailError } from './errors'

export function moderationEmailTarget(
  kind: unknown,
  inquiryId: string,
  journeyLocale: unknown,
): { actionUrl: string; locale: 'de' | 'en' } {
  if (kind !== 'patient') {
    const actionUrl = new URL(`/?inquiry=${encodeURIComponent(inquiryId)}`, getClinicDashboardOrigin()).toString()
    return { actionUrl, locale: 'en' }
  }

  const origin = new URL(process.env.NEXT_PUBLIC_SERVER_URL ?? '')
  if (
    !['https:', 'http:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  )
    throw new TransactionalEmailError('source-missing')

  const locale = journeyLocale === 'de' ? 'de' : 'en'
  return { actionUrl: new URL(patientInquiriesPath(locale, inquiryId), origin).toString(), locale }
}
