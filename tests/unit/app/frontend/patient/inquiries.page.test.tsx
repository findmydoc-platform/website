import React from 'react'
import { createTranslator } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const routeMocks = vi.hoisted(() => ({
  controller: vi.fn(() => null),
  getMessages: vi.fn(),
  getPayload: vi.fn(),
  headers: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('not-found')
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
  resolveAuth: vi.fn(),
}))

vi.mock('next-intl/server', () => ({
  getMessages: routeMocks.getMessages,
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
    createTranslator({ locale, namespace, messages: await routeMocks.getMessages({ locale }) }),
}))

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next/headers', () => ({ headers: routeMocks.headers }))
vi.mock('next/navigation', () => ({ notFound: routeMocks.notFound, redirect: routeMocks.redirect }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: routeMocks.getPayload,
}))
vi.mock('@/features/favorites/server', () => ({ resolveFavoriteClinicAuthContext: routeMocks.resolveAuth }))
vi.mock('@/features/patientInquiries/PatientInquiriesController.client', () => ({
  PatientInquiriesController: routeMocks.controller,
}))

describe('patient inquiries routes', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    routeMocks.getMessages.mockImplementation(({ locale }) => ({
      unrelated: 'Unrelated private render fixture',
      website: {
        inquiry: {
          inbox: {
            account: `Fixture account ${locale}`,
            conversation: { composer: `Fixture conversation composer ${locale}` },
            moderation: {
              status: { restricted: 'Fixture restricted', messageRestricted: 'Fixture message restricted' },
            },
            metadata: {
              index: { title: `Fixture list title ${locale}`, description: 'Fixture list description' },
              detail: { title: `Fixture detail title ${locale}`, description: 'Fixture detail description' },
            },
          },
          handoff: { readError: `Fixture handoff failure ${locale}` },
        },
      },
    }))
    routeMocks.getPayload.mockResolvedValue({})
    routeMocks.headers.mockResolvedValue(new Headers())
    routeMocks.resolveAuth.mockResolvedValue({ isPatient: true, patient: { id: 'patient-synthetic' } })
  })

  it('redirects an unauthenticated index request to the exact patient return target', async () => {
    routeMocks.resolveAuth.mockResolvedValue({ isPatient: false, patient: null })
    const page = await import('@/app/(frontend)/patient/inquiries/page')

    await expect(page.default()).rejects.toThrow('redirect:/login/patient?next=%2Fpatient%2Finquiries')
  })

  it('redirects an unauthenticated English detail request to the exact protected return target', async () => {
    routeMocks.resolveAuth.mockResolvedValue({ isPatient: false, patient: null })
    const page = await import('@/app/(frontend)/en/patient/inquiries/[inquiryId]/page')
    await expect(page.default({ params: Promise.resolve({ inquiryId: 'synthetic+id' }) })).rejects.toThrow(
      'redirect:/en/login/patient?next=%2Fen%2Fpatient%2Finquiries%2Fsynthetic%252Bid',
    )
  })

  it('uses the actual URL segment for an exact return when Next passes an encoded parameter', async () => {
    routeMocks.headers.mockResolvedValue(
      new Headers({ 'x-findmydoc-frontend-path': '/en/patient/inquiries/synthetic%2Breturn' }),
    )
    routeMocks.resolveAuth.mockResolvedValue({ isPatient: false, patient: null })
    const page = await import('@/app/(frontend)/en/patient/inquiries/[inquiryId]/page')

    await expect(page.default({ params: Promise.resolve({ inquiryId: 'synthetic%2Breturn' }) })).rejects.toThrow(
      'redirect:/en/login/patient?next=%2Fen%2Fpatient%2Finquiries%2Fsynthetic%252Breturn',
    )
  })

  it('preserves the opaque inquiry id in the authenticated detail and login paths', async () => {
    const page = await import('@/app/(frontend)/patient/inquiries/[inquiryId]/page')
    const result = (await page.default({
      params: Promise.resolve({ inquiryId: 'inquiry_opaque-1' }),
    })) as React.ReactElement

    expect(result.type).toBe(routeMocks.controller)
    expect(result.props).toMatchObject({
      initialInquiryId: 'inquiry_opaque-1',
      loginHref: '/login/patient?next=%2Fpatient%2Finquiries%2Finquiry_opaque-1',
      mode: 'detail',
    })
  })

  it('ships only list copy and active-locale handoff text for the authenticated index', async () => {
    const page = await import('@/app/(frontend)/en/patient/inquiries/page')
    const result = (await page.default()) as React.ReactElement<{ messages: unknown }>

    const messages = JSON.stringify(result.props.messages)
    expect(messages).toContain('Fixture list title en')
    expect(messages).toContain('Fixture handoff failure en')
    expect(messages).toContain('Fixture restricted')
    expect(messages).not.toContain('Fixture detail title')
    expect(messages).not.toContain('Fixture conversation composer')
    expect(messages).not.toContain('Fixture message restricted')
    expect(messages).not.toContain('Unrelated private render fixture')
  })

  it('uses the selected English revision for detail metadata', async () => {
    const page = await import('@/app/(frontend)/en/patient/inquiries/[inquiryId]/page')

    expect(await page.generateMetadata()).toMatchObject({
      title: expect.stringContaining('Fixture detail title en'),
      description: 'Fixture detail description',
      robots: { index: false, follow: false },
    })
  })

  it('rejects an overlong route id before auth or service work', async () => {
    const page = await import('@/app/(frontend)/patient/inquiries/[inquiryId]/page')

    await expect(page.default({ params: Promise.resolve({ inquiryId: 'x'.repeat(101) }) })).rejects.toThrow('not-found')
    expect(routeMocks.resolveAuth).not.toHaveBeenCalled()
  })
})
