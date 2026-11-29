import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import configPromise from '@payload-config'
import { createLocalReq, getPayload } from 'payload'
import { getInquiryHandoffTranslator } from '@/features/inquiryPreparations/copy'
import { readPreparationBinding } from '@/features/inquiryPreparations/context'
import { readInquiryPreparations } from '@/features/inquiryCommunication/service'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'

import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { resolveFavoriteClinicAuthContext } from '@/features/favorites/server'
import { PatientInquiriesController } from '@/features/patientInquiries/PatientInquiriesController.client'
import { getInquiryTranslator } from '@/features/uiCopy/inquiry'
import { patientInquiriesLocaleFromPath, patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { FRONTEND_PATH_HEADER, type UiCopyLocale } from '@/i18n/requestLocale'
import { createSiteMetadata } from '@/utilities/generateMeta'

export type PatientInquiryDetailProps = { params: Promise<{ inquiryId: string }> }

export function patientInquiriesMetadata(locale: UiCopyLocale, mode: 'detail' | 'index') {
  const t = getInquiryTranslator(locale)
  return {
    ...createSiteMetadata({
      title: t(`inbox.metadata.${mode}.title`),
      description: t(`inbox.metadata.${mode}.description`),
      path: patientInquiriesPath(locale),
    }),
    robots: { index: false, follow: false },
  }
}

export async function renderPatientInquiriesIndex(locale: UiCopyLocale) {
  const requestHeaders = await headers()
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
      initialError = getInquiryHandoffTranslator(locale)('handoff.readError')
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

export async function renderPatientInquiryDetail(locale: UiCopyLocale, { params }: PatientInquiryDetailProps) {
  const { inquiryId: routeInquiryId } = await params
  const requestHeaders = await headers()
  const pathname = requestHeaders.get(FRONTEND_PATH_HEADER)
  const prefix = `${patientInquiriesPath(locale)}/`
  let inquiryId = routeInquiryId

  // The proxy records the request pathname before Next normalizes dynamic params.
  if (pathname?.startsWith(prefix) && patientInquiriesLocaleFromPath(pathname) === locale) {
    try {
      inquiryId = decodeURIComponent(pathname.slice(prefix.length).replace(/\/$/, ''))
    } catch {
      notFound()
    }
  }
  if (!inquiryId || inquiryId.length > 100) notFound()

  const loginHref = buildPatientLoginHref(patientInquiriesPath(locale, inquiryId), locale)
  const payload = await getPayload({ config: configPromise })
  const authContext = await resolveFavoriteClinicAuthContext({ payload, headers: requestHeaders })

  if (!authContext.patient) redirect(loginHref)

  return <PatientInquiriesController initialInquiryId={inquiryId} locale={locale} loginHref={loginHref} mode="detail" />
}
