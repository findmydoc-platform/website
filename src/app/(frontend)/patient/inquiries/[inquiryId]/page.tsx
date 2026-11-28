import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { resolveFavoriteClinicAuthContext } from '@/features/favorites/server'
import { PatientInquiriesController } from '@/features/patientInquiries/PatientInquiriesController.client'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { UI_COPY_LOCALE_HEADER } from '@/i18n/requestLocale'
import { createSiteMetadata } from '@/utilities/generateMeta'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  ...createSiteMetadata({
    title: 'Clinic inquiry',
    description: 'Read and reply to a private clinic inquiry.',
    path: '/patient/inquiries',
  }),
  robots: { index: false, follow: false },
}

export default async function PatientInquiryDetailPage({ params }: { params: Promise<{ inquiryId: string }> }) {
  const { inquiryId } = await params
  if (!inquiryId || inquiryId.length > 100) notFound()

  const requestHeaders = await headers()
  const locale = requestHeaders.get(UI_COPY_LOCALE_HEADER) === 'en' ? 'en' : 'de'
  const loginHref = buildPatientLoginHref(patientInquiriesPath(locale, inquiryId), locale)
  const payload = await getPayload({ config: configPromise })
  const authContext = await resolveFavoriteClinicAuthContext({ payload, headers: requestHeaders })

  if (!authContext.patient) redirect(loginHref)

  return <PatientInquiriesController initialInquiryId={inquiryId} locale={locale} loginHref={loginHref} mode="detail" />
}
