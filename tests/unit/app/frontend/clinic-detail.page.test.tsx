import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_SITE_DESCRIPTION } from '@/utilities/socialPreview'

const routeMocks = vi.hoisted(() => ({
  clinicDetailComponent: vi.fn(() => null),
  cookies: vi.fn(),
  draftMode: vi.fn(),
  findFavoriteClinicStateRecord: vi.fn(),
  getCachedPublicClinicDetailServerData: vi.fn(),
  getClinicDetailServerData: vi.fn(),
  getCookieConsentConfigs: vi.fn(),
  getPayload: vi.fn(),
  headers: vi.fn(),
  jsonLdScriptComponent: vi.fn(() => null),
  notFound: vi.fn(),
  resolveFavoriteClinicAuthContext: vi.fn(),
}))

vi.mock('@payload-config', () => ({
  default: {},
}))

vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return {
    ...actual,
    getPayload: routeMocks.getPayload,
  }
})

vi.mock('next/headers', () => ({
  cookies: routeMocks.cookies,
  draftMode: routeMocks.draftMode,
  headers: routeMocks.headers,
}))

vi.mock('next/navigation', () => ({
  notFound: routeMocks.notFound,
}))

vi.mock('@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client', () => ({
  ClinicDetailClientAdapter: routeMocks.clinicDetailComponent,
}))

vi.mock('@/features/cookieConsent', () => ({
  COOKIE_CONSENT_COOKIE_NAME: 'cookie-consent',
  parseCookieConsentState: vi.fn(),
}))

vi.mock('@/features/favorites/server', () => ({
  findFavoriteClinicStateRecord: routeMocks.findFavoriteClinicStateRecord,
  resolveFavoriteClinicAuthContext: routeMocks.resolveFavoriteClinicAuthContext,
}))

vi.mock('@/utilities/clinicDetail/serverData', () => ({
  getCachedPublicClinicDetailServerData: routeMocks.getCachedPublicClinicDetailServerData,
  getClinicDetailServerData: routeMocks.getClinicDetailServerData,
}))

vi.mock('@/app/(frontend)/_data/cookieConsent', () => ({
  getCookieConsentConfigs: routeMocks.getCookieConsentConfigs,
}))

vi.mock('@/utilities/structuredData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utilities/structuredData')>()),
  JsonLdScript: routeMocks.jsonLdScriptComponent,
}))

type ReactNodeLike = React.ReactNode

const findElementByType = (node: ReactNodeLike, type: unknown): React.ReactElement<Record<string, unknown>> | null => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElementByType(child, type)
      if (match) {
        return match
      }
    }

    return null
  }

  if (!React.isValidElement(node)) {
    return null
  }

  const element = node as React.ReactElement<{ children?: ReactNodeLike }>

  if (element.type === type) {
    return element as React.ReactElement<Record<string, unknown>>
  }

  return findElementByType(element.props.children, type)
}

const clinicDetailData = {
  clinicId: 42,
  clinicSlug: 'berlin-health',
  clinicName: 'Berlin Health',
  breadcrumbs: [
    { label: 'Home', href: '/' },
    { label: 'Clinics', href: '/listing-comparison' },
    { label: 'Berlin Health', href: '/clinics/berlin-health' },
  ],
  heroImage: { src: '/hero.jpg', alt: 'Berlin Health' },
  description: 'Clinic description.',
  trust: {
    ratingValue: null,
    reviewCount: 0,
    verification: 'gold' as const,
    accreditations: [],
    languages: [],
  },
  reviews: {
    totalCount: 0,
    items: [],
  },
  treatments: [],
  doctors: [],
  location: {},
  freshness: {
    sourceCollections: ['clinics'],
  },
  contactHref: '/contact?clinic=berlin-health&source=clinic-detail',
}

describe('frontend clinic detail route', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    routeMocks.cookies.mockResolvedValue({ get: vi.fn(() => null), getAll: vi.fn(() => []) })
    routeMocks.draftMode.mockResolvedValue({ isEnabled: false })
    routeMocks.getCachedPublicClinicDetailServerData.mockResolvedValue(clinicDetailData)
    routeMocks.getClinicDetailServerData.mockResolvedValue(clinicDetailData)
    routeMocks.getCookieConsentConfigs.mockResolvedValue({ de: null, en: null })
    routeMocks.getPayload.mockResolvedValue({})
    routeMocks.headers.mockResolvedValue(new Headers())
    routeMocks.resolveFavoriteClinicAuthContext.mockResolvedValue({
      isPatient: false,
      patient: null,
    })
  })

  it('renders clinic detail JSON-LD from clinic detail server data', async () => {
    const pageModule = await import('@/app/(frontend)/clinics/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'berlin-health' }),
    })

    expect(routeMocks.getCachedPublicClinicDetailServerData).toHaveBeenCalledWith('berlin-health', 'de')
    expect(routeMocks.getClinicDetailServerData).not.toHaveBeenCalled()
    const jsonLdElement = findElementByType(result, routeMocks.jsonLdScriptComponent) as React.ReactElement<{
      data: unknown
    }> | null
    expect(jsonLdElement?.props.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ '@type': 'MedicalClinic', description: clinicDetailData.description }),
      ]),
    )

    const clinicDetailElement = findElementByType(result, routeMocks.clinicDetailComponent) as React.ReactElement<{
      data: unknown
    }> | null
    expect(clinicDetailElement?.props.data).toEqual({
      ...clinicDetailData,
      breadcrumbs: [{ ...clinicDetailData.breadcrumbs[0], hrefLang: 'de' }, ...clinicDetailData.breadcrumbs.slice(1)],
    })
  })

  it('keeps the metadata fallback for a clinic without describing it in the profile or JSON-LD', async () => {
    routeMocks.getCachedPublicClinicDetailServerData.mockResolvedValue({ ...clinicDetailData, description: '' })
    const page = await import('@/app/(frontend)/clinics/[slug]/page')
    const args = { params: Promise.resolve({ slug: 'berlin-health' }) }
    const metadata = await page.generateMetadata(args)
    const result = await page.default(args)

    expect(metadata.description).toMatch(/\S/)
    expect(metadata.description).not.toBe(DEFAULT_SITE_DESCRIPTION)
    const profile = findElementByType(result, routeMocks.clinicDetailComponent)
    expect(profile?.props.data).toMatchObject({ description: '' })
    const script = findElementByType(result, routeMocks.jsonLdScriptComponent)
    const nodes = script?.props.data as Array<Record<string, unknown>> | undefined
    const clinic = nodes?.find((node) => node['@type'] === 'MedicalClinic')
    expect(clinic).toBeDefined()
    expect(clinic).not.toHaveProperty('description')
  })

  it('gives opt-in English search traffic its own canonical and links back to the same German clinic', async () => {
    const { generateMetadata } = await import('@/app/(frontend)/en/clinics/[slug]/page')
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'berlin-health' }) })

    expect(metadata.alternates).toEqual({
      canonical: '/en/clinics/berlin-health',
      languages: {
        de: '/clinics/berlin-health',
        en: '/en/clinics/berlin-health',
        'x-default': '/clinics/berlin-health',
      },
    })
  })

  it('keeps draft clinic detail reads live', async () => {
    routeMocks.draftMode.mockResolvedValue({ isEnabled: true })
    const pageModule = await import('@/app/(frontend)/clinics/[slug]/page')

    await pageModule.default({
      params: Promise.resolve({ slug: 'berlin-health' }),
    })

    expect(routeMocks.getClinicDetailServerData).toHaveBeenCalledWith({}, 'berlin-health', {
      draft: true,
      locale: 'de',
    })
    expect(routeMocks.getCachedPublicClinicDetailServerData).not.toHaveBeenCalled()
  })

  it('passes server-resolved patient account data to the private clinic form context', async () => {
    routeMocks.resolveFavoriteClinicAuthContext.mockResolvedValue({
      isPatient: true,
      patient: {
        id: 17,
        email: 'account.patient@example.com',
        firstName: 'Account',
        lastName: 'Patient',
        phoneNumber: '+49 30 123456',
      },
    })
    routeMocks.findFavoriteClinicStateRecord.mockResolvedValue({})
    const pageModule = await import('@/app/(frontend)/clinics/[slug]/page')
    const result = await pageModule.default({ params: Promise.resolve({ slug: 'berlin-health' }) })

    const clinicDetailElement = findElementByType(result, routeMocks.clinicDetailComponent)
    expect(clinicDetailElement?.props.inquiryCreation).toEqual({
      kind: 'authenticated',
      loginHref: '/login/patient?next=%2Fclinics%2Fberlin-health',
      account: {
        id: '17',
        email: 'account.patient@example.com',
        firstName: 'Account',
        lastName: 'Patient',
        phoneNumber: '+49 30 123456',
      },
    })
  })

  it.each([
    { headers: new Headers(), cookieName: 'sb-synthetic-auth-token.0' },
    { headers: new Headers({ Authorization: 'Bearer synthetic-non-patient' }), cookieName: undefined },
  ])('offers guest preparation when authentication does not resolve to a patient', async ({ headers, cookieName }) => {
    routeMocks.headers.mockResolvedValue(headers)
    routeMocks.cookies.mockResolvedValue({
      get: vi.fn(() => null),
      getAll: vi.fn(() => (cookieName ? [{ name: cookieName, value: 'unresolved' }] : [])),
    })
    const pageModule = await import('@/app/(frontend)/clinics/[slug]/page')
    const result = await pageModule.default({ params: Promise.resolve({ slug: 'berlin-health' }) })

    const clinicDetailElement = findElementByType(result, routeMocks.clinicDetailComponent)
    expect(clinicDetailElement?.props.inquiryCreation).toEqual({ kind: 'guest' })
  })
})
