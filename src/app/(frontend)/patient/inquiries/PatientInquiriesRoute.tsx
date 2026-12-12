import { getMessages, getTranslations } from 'next-intl/server'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import configPromise from '@payload-config'
import { createLocalReq, getPayload } from 'payload'
import { readPreparationBinding } from '@/features/inquiryPreparations/context'
import { readInquiryPreparations } from '@/features/inquiryCommunication/service'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'

import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { resolveFavoriteClinicAuthContext } from '@/features/favorites/server'
import { PatientInquiriesController } from '@/features/patientInquiries/PatientInquiriesController.client'
import { selectInquiryMessages } from '@/features/uiCopy/inquiry'
import { patientInquiriesLocaleFromPath, patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { FRONTEND_PATH_HEADER, type UiCopyLocale } from '@/i18n/requestLocale'
import { createSiteMetadata } from '@/utilities/generateMeta'

export type PatientInquiryDetailProps = { params: Promise<{ inquiryId: string }> }

export async function patientInquiriesMetadata(locale: UiCopyLocale, mode: 'detail' | 'index') {
  const t = await getTranslations({ locale, namespace: 'website.inquiry.inbox.metadata' })
  return {
    ...createSiteMetadata({
      title: t(`${mode}.title`),
      description: t(`${mode}.description`),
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
      const t = await getTranslations({ locale, namespace: 'website.inquiry.handoff' })
      initialError = t('readError')
    }
  }

  return (
    <PatientInquiriesController
      locale={locale}
      loginHref={loginHref}
      messages={selectInquiryMessages(await getMessages({ locale }), 'index')}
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

  return (
    <PatientInquiriesController
      initialInquiryId={inquiryId}
      locale={locale}
      loginHref={loginHref}
      messages={selectInquiryMessages(await getMessages({ locale }), 'detail')}
      mode="detail"
    />
  )
}
