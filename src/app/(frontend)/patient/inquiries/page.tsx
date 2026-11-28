import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import configPromise from '@payload-config'
import { createLocalReq, getPayload } from 'payload'
import { readPreparationBinding } from '@/features/inquiryPreparations/context'
import { readInquiryPreparations } from '@/features/inquiryCommunication/service'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'

import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { resolveFavoriteClinicAuthContext } from '@/features/favorites/server'
import { PatientInquiriesController } from '@/features/patientInquiries/PatientInquiriesController.client'
import { getInquiryTranslator } from '@/features/uiCopy/inquiry'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { UI_COPY_LOCALE_HEADER } from '@/i18n/requestLocale'
import { createSiteMetadata } from '@/utilities/generateMeta'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  ...createSiteMetadata({
    title: 'My inquiries',
    description: 'Read and reply to private clinic inquiries from your patient account.',
    path: '/patient/inquiries',
  }),
  robots: { index: false, follow: false },
}

export default async function PatientInquiriesIndexPage() {
  const requestHeaders = await headers()
  const locale = requestHeaders.get(UI_COPY_LOCALE_HEADER) === 'en' ? 'en' : 'de'
  const loginHref = buildPatientLoginHref(patientInquiriesPath(locale), locale)
  const payload = await getPayload({ config: configPromise })
  const authContext = await resolveFavoriteClinicAuthContext({ payload, headers: requestHeaders })

  if (!authContext.patient) redirect(loginHref)

  const initialItems: PreparationReceipt[] = []
  let initialError: string | undefined
  const binding = readPreparationBinding(requestHeaders)
  if (binding) {
    try {
      const req = await createLocalReq({ user: { ...authContext.patient, collection: 'patients' } }, payload)
      req.headers = new Headers(requestHeaders)
      let cursor: number | null = null
      do {
        const page = await readInquiryPreparations(req, binding, cursor ?? undefined)
        initialItems.push(...page.preparations.filter((item) => item.status !== 'submitted'))
        cursor = page.nextCursor
      } while (cursor)
    } catch {
      initialError = getInquiryTranslator(locale)('handoff.readError')
    }
  }

  return (
    <PatientInquiriesController
      locale={locale}
      loginHref={loginHref}
      mode="index"
      initialPreparations={initialItems}
      preparationError={initialError}
    />
  )
}
