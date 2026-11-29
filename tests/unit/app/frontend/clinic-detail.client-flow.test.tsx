// @vitest-environment jsdom
import React from 'react'
import '@testing-library/jest-dom'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ClinicDetailClientAdapter } from '@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client'
import {
  clearCookieConsentFromDocument,
  createCookieConsentState,
  writeCookieConsentToDocument,
} from '@/features/cookieConsent/cookie'
import { DEFAULT_COOKIE_CONSENT_CONFIG } from '@/features/cookieConsent/normalizeGlobal'
import { clinicDetailFixture } from '@/stories/fixtures/clinicDetail'

vi.mock('@/posthog/client-api', () => ({
  usePostHogAnalyticsReady: () => true,
  postHogBrowserEvents: {
    clinicProfileViewed: vi.fn(),
    clinicInquiryStarted: vi.fn(() => true),
  },
}))

const originalFetch = global.fetch

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('scrollBy', vi.fn())
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
})

afterEach(() => {
  cleanup()
  clearCookieConsentFromDocument()
  global.fetch = originalFetch
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('ClinicDetailClientAdapter flow', () => {
  it('keeps the directory tabs available on a sparse public profile without offering inquiry submission', () => {
    render(
      <ClinicDetailClientAdapter
        data={{ ...clinicDetailFixture, doctors: [], treatments: [], reviews: { totalCount: 0, items: [] } }}
      />,
    )

    expect(screen.getAllByRole('tab')).toHaveLength(4)
    expect(screen.queryByRole('form', { name: 'Clinic appointment request' })).not.toBeInTheDocument()
  })

  it('mounts and removes the external map as functional consent changes', () => {
    const config = DEFAULT_COOKIE_CONSENT_CONFIG
    const { container } = render(
      <ClinicDetailClientAdapter
        data={{
          ...clinicDetailFixture,
          location: { fullAddress: '1 Example Street', coordinates: { lat: 52, lng: 13 } },
        }}
        cookieConsentConfig={config}
      />,
    )
    const openStreetMap = () => container.querySelector('iframe[src^="https://www.openstreetmap.org/"]')
    expect(openStreetMap()).toBeNull()

    act(() =>
      writeCookieConsentToDocument(
        createCookieConsentState({
          choice: 'customized',
          categories: { functional: true },
          version: config.consentVersion,
        }),
      ),
    )
    expect(openStreetMap()).toBeInTheDocument()

    act(() =>
      writeCookieConsentToDocument(
        createCookieConsentState({
          choice: 'rejected',
          categories: { functional: false },
          version: config.consentVersion,
        }),
      ),
    )
    expect(openStreetMap()).toBeNull()
    expect(screen.getAllByText('1 Example Street').length).toBeGreaterThan(0)
  })

  it.each(['de', 'en'] as const)(
    'associates the clinic-specific privacy explanation with the required consent in %s',
    (locale) => {
      const clinicName = 'Example Clinic for Consent'
      render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, clinicName }} locale={locale} />)

      const consent = within(screen.getByRole('form')).getByRole('checkbox')
      expect(consent).toBeRequired()
      expect(consent).not.toBeChecked()
      expect(consent).not.toHaveAccessibleName(new RegExp(clinicName))
      expect(consent).toHaveAccessibleDescription(new RegExp(clinicName))
    },
  )

  it('keeps the two favorite controls in sync and uses the returned record when removing it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ doc: { id: 77 } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    global.fetch = fetchMock

    render(
      <ClinicDetailClientAdapter
        data={clinicDetailFixture}
        favorite={{ isPatient: true, favoriteId: null, loginHref: '/en/login/patient' }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByRole('button', { name: 'Clinic saved', pressed: true })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Saved', pressed: true })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Clinic saved', pressed: true }))
    expect(await screen.findByRole('button', { name: 'Save', pressed: false })).toBeEnabled()
    expect(fetchMock).toHaveBeenCalledWith('/api/favoriteclinics/77', expect.objectContaining({ method: 'DELETE' }))
  })

  it('shows an expired-session response from the route adapter in the real contact form', async () => {
    global.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: 'INQUIRY_UNAUTHORIZED' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    render(
      <ClinicDetailClientAdapter
        data={{ ...clinicDetailFixture, doctors: clinicDetailFixture.doctors.slice(0, 1) }}
        inquiryCreation={{
          kind: 'authenticated',
          loginHref: '/login/patient?next=%2Fclinics%2Fberlin-health-clinic',
          account: {
            email: 'ada@example.com',
            firstName: 'Ada',
            lastName: 'Lovelace',
            phoneNumber: '+49 30 123456',
          },
        }}
      />,
    )

    const form = screen.getByRole('form', { name: 'Clinic appointment request' })
    const contactForm = within(form)
    fireEvent.click(contactForm.getByRole('combobox', { name: 'Doctor' }))
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Search doctor options' })).getByRole('option', {
        name: clinicDetailFixture.doctors[0]!.name,
      }),
    )
    fireEvent.change(contactForm.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'Please contact me.' },
    })
    fireEvent.click(contactForm.getByRole('checkbox'))
    fireEvent.click(contactForm.getByRole('button', { name: 'Send inquiry' }))

    expect(await contactForm.findByRole('link', { name: 'Sign in again' })).toHaveAttribute(
      'href',
      '/login/patient?next=%2Fclinics%2Fberlin-health-clinic',
    )
    expect(contactForm.getByRole('button', { name: 'Send inquiry' })).toBeDisabled()
    expect(global.fetch).toHaveBeenCalledWith('/api/patient/inquiries', expect.objectContaining({ method: 'POST' }))
  })
})
