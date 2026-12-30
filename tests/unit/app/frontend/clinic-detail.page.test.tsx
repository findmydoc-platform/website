import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import React from 'react'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import { createTranslator } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClinicDetailClientAdapter } from '@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client'
import type { ClinicProfileCopyInput } from '@/features/clinicDetail/profileCopy'
import { readInquiryConsentEvidence } from '@/features/inquiryCommunication/consent'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { clinicDetailFixture } from '@/stories/fixtures/clinicDetail'
import { DEFAULT_SITE_DESCRIPTION } from '@/utilities/socialPreview'

const routeMocks = vi.hoisted(() => ({
  clinicDetailComponent: vi.fn<(props: React.ComponentProps<typeof ClinicDetailClientAdapter>) => React.ReactNode>(
    () => null,
  ),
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

vi.mock('next-intl/server', () => {
  const messages = (locale: string) => (locale === 'en' ? englishMessages : germanMessages)
  return {
    getMessages: async ({ locale }: { locale: string }) => messages(locale),
    getTranslations: async ({ locale, namespace }: { locale: string; namespace: 'website.errors' }) =>
      createTranslator({ locale, namespace, messages: messages(locale) }),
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

    routeMocks.clinicDetailComponent.mockReset()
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

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('keeps clinic breadcrumbs and the treatment comparison link on the reviewed revision', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } })
    vi.stubGlobal('scrollBy', vi.fn())
    const draft = '00000000-0000-0000-0000-000000000001'
    const revision = 'a'.repeat(40)
    const root = '/ui-copy-review/' + draft + '/' + revision
    routeMocks.headers.mockResolvedValue(new Headers({ [TEAM_COPY_REVIEW_HEADER]: draft + '/' + revision }))
    routeMocks.getPayload.mockResolvedValue({ find: async () => ({ docs: [{ slug: 'home' }] }) })
    const [treatment] = clinicDetailFixture.treatments
    if (!treatment) throw new Error('Expected a treatment fixture')
    routeMocks.getCachedPublicClinicDetailServerData.mockResolvedValue({
      ...clinicDetailFixture,
      breadcrumbs: [
        { label: 'Home', href: '/en' },
        { label: 'Clinics', href: '/en/listing-comparison' },
        { label: clinicDetailFixture.clinicName, href: '/en/clinics/berlin-health-clinic' },
      ],
      treatments: [{ ...treatment, comparisonLink: { href: '/en/listing-comparison?treatment=42', label: 'Compare' } }],
    })
    const { ClinicDetailClientAdapter } = await vi.importActual<
      typeof import('@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client')
    >('@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client')
    routeMocks.clinicDetailComponent.mockImplementation((props) => <ClinicDetailClientAdapter {...props} />)
    const { ProductCopyPreview } = await import('@/app/(frontend)/_components/ProductCopyPreview')
    render(
      await ProductCopyPreview({
        root,
        title: 'Review fixture',
        target: { kind: 'clinic-profile', locale: 'en', slug: clinicDetailFixture.clinicSlug },
      }),
    )

    const [home, comparison] = within(screen.getByRole('navigation', { name: /breadcrumb/i })).getAllByRole('link')
    expect(home?.getAttribute('href')).toBe(root + '/en')
    expect(comparison?.getAttribute('href')).toBe(root + '/en/listing-comparison')

    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(treatment.name) })[0]!)
    const dialog = await screen.findByRole('dialog', { name: treatment.name })
    expect(
      within(dialog)
        .getByRole('link', { name: /compare clinics/i })
        .getAttribute('href'),
    ).toBe(root + '/en/listing-comparison?treatment=42')
  })

  it('renders clinic detail JSON-LD from clinic detail server data', async () => {
    const pageModule = await import('@/app/(frontend)/clinics/[slug]/page')
    const result = await pageModule.default({
      params: Promise.resolve({ slug: 'berlin-health' }),
    })

    expect(routeMocks.getCachedPublicClinicDetailServerData).toHaveBeenCalledWith(
      'berlin-health',
      'de',
      expect.any(Function),
    )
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

  it.each(['de', 'en'])(
    'shows only published %s clinic details after losing staff access in draft mode',
    async (locale) => {
      routeMocks.draftMode.mockResolvedValue({ isEnabled: true })
      routeMocks.getPayload.mockResolvedValue({ auth: async () => ({ user: null }), find: async () => ({ docs: [] }) })
      const pageModule =
        locale === 'en'
          ? await import('@/app/(frontend)/en/clinics/[slug]/page')
          : await import('@/app/(frontend)/clinics/[slug]/page')
      await pageModule.default({ params: Promise.resolve({ slug: 'berlin-health' }) })
      expect(routeMocks.getClinicDetailServerData).not.toHaveBeenCalled()
      expect(routeMocks.getCachedPublicClinicDetailServerData).toHaveBeenCalled()
    },
  )

  it('keeps draft clinic detail reads live for staff', async () => {
    routeMocks.draftMode.mockResolvedValue({ isEnabled: true })
    const payload = { auth: async () => ({ user: { collection: 'platformStaff' } }) }
    routeMocks.getPayload.mockResolvedValue(payload)
    const pageModule = await import('@/app/(frontend)/clinics/[slug]/page')

    await pageModule.default({
      params: Promise.resolve({ slug: 'berlin-health' }),
    })

    expect(routeMocks.getClinicDetailServerData).toHaveBeenCalledWith(
      payload,
      'berlin-health',
      {
        draft: true,
        locale: 'de',
      },
      expect.any(Function),
    )
    expect(routeMocks.getCachedPublicClinicDetailServerData).not.toHaveBeenCalled()
  })

  it('opens a Copy preview with published clinic content and no patient session lookup', async () => {
    routeMocks.draftMode.mockResolvedValue({ isEnabled: true })
    routeMocks.headers.mockResolvedValue(new Headers({ [PERSONAL_COPY_PREVIEW_HEADER]: 'preview-identity' }))
    const page = await import('@/app/(frontend)/clinics/[slug]/page')
    const result = await page.default({ params: Promise.resolve({ slug: 'berlin-health' }) })

    expect(routeMocks.getCachedPublicClinicDetailServerData).toHaveBeenCalled()
    expect(routeMocks.getClinicDetailServerData).not.toHaveBeenCalled()
    expect(routeMocks.resolveFavoriteClinicAuthContext).not.toHaveBeenCalled()
    expect(routeMocks.findFavoriteClinicStateRecord).not.toHaveBeenCalled()
    const profile = findElementByType(result, routeMocks.clinicDetailComponent)
    expect(profile?.props).toMatchObject({ preview: true, inquiryCreation: { kind: 'guest' } })
    expect(profile?.props.consentEvidence).toBeUndefined()
  })

  it('binds both visible guest consent clauses to the published inquiry preparation form', async () => {
    const page = await import('@/app/(frontend)/clinics/[slug]/page')
    const result = await page.default({ params: Promise.resolve({ slug: 'berlin-health' }) })
    const profile = findElementByType(result, routeMocks.clinicDetailComponent)
    const { copyInput, consentEvidence } = profile?.props as {
      copyInput: ClinicProfileCopyInput
      consentEvidence: string
    }
    const proofContext = { clinicId: String(clinicDetailData.clinicId), locale: 'de', kind: 'preparation' } as const
    expect(readInquiryConsentEvidence(proofContext, consentEvidence)).toBe(
      [copyInput.inquiry.form.consent, copyInput.overview.inquiry.accountAuthorization].join('\n'),
    )
    expect(readInquiryConsentEvidence({ ...proofContext, kind: 'direct' }, consentEvidence)).toBeNull()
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
      loginHref: '/login/patient?next=%2F',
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
