import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const routeMocks = vi.hoisted(() => ({
  controller: vi.fn(() => null),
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

  it('rejects an overlong route id before auth or service work', async () => {
    const page = await import('@/app/(frontend)/patient/inquiries/[inquiryId]/page')

    await expect(page.default({ params: Promise.resolve({ inquiryId: 'x'.repeat(101) }) })).rejects.toThrow('not-found')
    expect(routeMocks.resolveAuth).not.toHaveBeenCalled()
  })
})
