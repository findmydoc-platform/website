import '@testing-library/jest-dom'
import React from 'react'
import { gunzipSync } from 'node:zlib'
import { locks } from 'node:worker_threads'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/clinics/synthetic-clinic', useRouter: () => router }))
vi.mock('@/auth/utilities/loginHandler', () => ({ handleLogin: vi.fn() }))

const fetchTransport = vi.fn<typeof fetch>()

const profile = {
  clinic_id: '42',
  clinic_slug: 'synthetic-clinic',
  page_path: '/clinics/synthetic-clinic',
  source_route: 'clinic_detail' as const,
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.doMock('posthog-js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('posthog-js')>()
    return { ...actual, default: new actual.PostHog() }
  })
  vi.stubGlobal('localStorage', window.localStorage)
  vi.stubGlobal('sessionStorage', window.sessionStorage)
  localStorage.clear()
  sessionStorage.clear()
  for (const cookie of document.cookie.split(';')) {
    document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`
  }
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('scrollBy', vi.fn())
  vi.stubGlobal('scrollTo', vi.fn())
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } })
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 0),
  )
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_synthetic_consent_test')
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://analytics.example.test')
  fetchTransport.mockReset().mockImplementation(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchTransport)
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => {})
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: vi.fn(() => true) })
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
})

afterEach(() => {
  cleanup()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'cookie')
  Reflect.deleteProperty(document, 'fonts')
  Reflect.deleteProperty(navigator, 'locks')
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.doUnmock('posthog-js')
})

describe('browser consent with the installed PostHog SDK', () => {
  it.each([
    ['accepted', { analytics: true, functional: true, marketing: true }],
    ['rejected', { analytics: false, functional: false, marketing: false }],
    ['customized', { analytics: false, functional: true, marketing: false }],
  ] as const)('stores a new %s choice for 90 days from saving', async (choice, categories) => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
    const { readCookieConsentFromDocument } = await import('@/features/cookieConsent/cookie')
    const api = await import('@/posthog/client-api')
    const cookieWrite = vi.spyOn(document, 'cookie', 'set')
    vi.setSystemTime(new Date('2026-11-11T12:00:00.000Z'))

    render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
    if (choice === 'customized') {
      fireEvent.click(screen.getByRole('button', { name: DEFAULT_COOKIE_CONSENT_CONFIG.banner.customizeLabel }))
      fireEvent.click(screen.getByRole('checkbox', { name: 'Functional cookies' }))
      fireEvent.click(screen.getByRole('button', { name: DEFAULT_COOKIE_CONSENT_CONFIG.settings.saveLabel }))
    } else {
      fireEvent.click(screen.getByRole('button', { name: choice === 'accepted' ? 'Accept all' : 'Reject all' }))
    }

    expect(cookieWrite.mock.calls.map(([cookie]) => cookie)).toContainEqual(
      expect.stringMatching(/^findmydoc_cookie_consent=.*; Max-Age=7776000; Path=\/; SameSite=Lax$/),
    )
    expect(readCookieConsentFromDocument(3)).toMatchObject({
      choice,
      categories,
      decidedAt: '2026-11-11T12:00:00.000Z',
    })
    expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(categories.analytics)
  })

  it('preserves a compatible 180-day decision older than 90 days until the visitor saves again', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { COOKIE_CONSENT_COOKIE_NAME, DEFAULT_COOKIE_CONSENT_CONFIG, createCookieConsentState } =
      await import('@/features/cookieConsent')
    const { readCookieConsentFromDocument, serializeCookieConsentState } =
      await import('@/features/cookieConsent/cookie')
    const api = await import('@/posthog/client-api')
    vi.setSystemTime(new Date('2026-11-11T12:00:00.000Z'))
    const legacyConsent = createCookieConsentState({
      choice: 'accepted',
      categories: { analytics: true, functional: true, marketing: true },
      version: 3,
      decidedAt: '2026-07-15T12:00:00.000Z',
    })
    document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=${serializeCookieConsentState(legacyConsent)}; Expires=Mon, 11 Jan 2027 12:00:00 GMT; Path=/; SameSite=Lax`
    const cookieWrite = vi.spyOn(document, 'cookie', 'set')
    const consentWrites = () =>
      cookieWrite.mock.calls
        .map(([cookie]) => cookie)
        .filter((cookie) => cookie.startsWith(`${COOKIE_CONSENT_COOKIE_NAME}=`))
    const view = render(
      <CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={legacyConsent} />,
    )

    fireEvent.click(screen.getByRole('button', { name: DEFAULT_COOKIE_CONSENT_CONFIG.reopenLabel }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Analytics cookies' }))
    fireEvent.click(screen.getByRole('button', { name: DEFAULT_COOKIE_CONSENT_CONFIG.settings.cancelLabel }))
    view.rerender(
      <CookieConsentClientAdapter
        config={{ ...DEFAULT_COOKIE_CONSENT_CONFIG, categories: [...DEFAULT_COOKIE_CONSENT_CONFIG.categories] }}
        initialConsent={null}
      />,
    )
    view.unmount()
    render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)

    expect(readCookieConsentFromDocument(3)).toEqual(legacyConsent)
    expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(true)
    expect(screen.queryByRole('button', { name: 'Accept all' })).not.toBeInTheDocument()
    expect(consentWrites()).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: DEFAULT_COOKIE_CONSENT_CONFIG.reopenLabel }))
    fireEvent.click(screen.getByRole('button', { name: DEFAULT_COOKIE_CONSENT_CONFIG.settings.saveLabel }))

    expect(consentWrites()).toEqual([
      expect.stringMatching(/^findmydoc_cookie_consent=.*; Max-Age=7776000; Path=\/; SameSite=Lax$/),
    ])
    expect(readCookieConsentFromDocument(3)).toEqual({
      ...legacyConsent,
      choice: 'customized',
      decidedAt: '2026-11-11T12:00:00.000Z',
    })
  })

  it.each(['missing', 'expired', 'malformed', 'version_incompatible'] as const)(
    'keeps optional analytics closed on a fresh mount with %s consent',
    async (condition) => {
      const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
      const { COOKIE_CONSENT_COOKIE_NAME, DEFAULT_COOKIE_CONSENT_CONFIG, createCookieConsentState } =
        await import('@/features/cookieConsent')
      const { serializeCookieConsentState } = await import('@/features/cookieConsent/cookie')
      const api = await import('@/posthog/client-api')
      vi.setSystemTime(new Date('2026-11-11T12:00:00.000Z'))
      const oldConsent = createCookieConsentState({
        choice: 'accepted',
        categories: { analytics: true, functional: true, marketing: true },
        version: condition === 'version_incompatible' ? 2 : 3,
        decidedAt: '2026-07-15T12:00:00.000Z',
      })
      if (condition !== 'missing') {
        const value = condition === 'malformed' ? '%invalid-json' : serializeCookieConsentState(oldConsent)
        const expiry = condition === 'expired' ? '; Expires=Tue, 10 Nov 2026 12:00:00 GMT' : ''
        document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=${value}; Path=/${expiry}`
      }

      render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={oldConsent} />)

      expect(screen.getByRole('button', { name: 'Accept all' })).toBeEnabled()
      expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(false)
      expect(api.getPostHogBrowserDiagnostics().sessionAvailable).toBe(false)
    },
  )

  it('captures the current profile once after consent without capturing retired CTA actions', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { ClinicDetailClientAdapter } = await import('../../fixtures/ClinicDetailCopyFixture')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
    const { clinicDetailFixture } = await import('@/stories/fixtures/clinicDetail')
    const api = await import('@/posthog/client-api')
    const { default: sdk } = await import('posthog-js')
    const events: string[] = []
    sdk.on('eventCaptured', (event) => events.push(event.event))
    const init = vi.spyOn(sdk, 'init')
    const treatment = clinicDetailFixture.treatments[0]!
    const view = render(
      <React.StrictMode>
        <ClinicDetailClientAdapter data={{ ...clinicDetailFixture, treatments: [treatment] }} />
        <CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />
      </React.StrictMode>,
    )
    const chooseTreatment = () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(treatment.name) }))
      const details = screen.getByRole('dialog', { name: treatment.name })
      fireEvent.click(within(details).getByRole('button', { name: 'Choose treatment & inquire' }))
    }
    expect(events).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(events.filter((name) => name === 'clinic_profile_viewed')).toHaveLength(1)
    chooseTreatment()
    expect(events.filter((name) => name === 'clinic_cta_clicked')).toHaveLength(0)
    act(() => {
      api.setPostHogAnalyticsConsent(false)
    })
    chooseTreatment()
    act(() => {
      api.setPostHogAnalyticsConsent(true)
    })
    expect(events.filter((name) => name === 'clinic_profile_viewed')).toHaveLength(1)
    expect(events.filter((name) => name === 'clinic_cta_clicked')).toHaveLength(0)
    expect(init).toHaveBeenCalledTimes(1)
    expect(sdk.get_session_id()).toBeTypeOf('string')
    view.unmount()
  })

  it('accepts one profile per SPA mount and keeps the session through rerenders', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { ClinicDetailClientAdapter } = await import('../../fixtures/ClinicDetailCopyFixture')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
    const { clinicDetailFixture } = await import('@/stories/fixtures/clinicDetail')
    const { default: sdk } = await import('posthog-js')

    const accepted: string[] = []
    sdk.on('eventCaptured', (event) => accepted.push(event.event))
    const composition = (profileVisible: boolean) => (
      <>
        <CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />
        {profileVisible ? <ClinicDetailClientAdapter data={clinicDetailFixture} /> : <div>Clinic listing</div>}
      </>
    )
    const view = render(composition(false))
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    const session = sdk.get_session_id()
    view.rerender(composition(true))
    view.rerender(composition(true))
    expect(accepted.filter((name) => name === 'clinic_profile_viewed')).toHaveLength(1)
    view.rerender(composition(false))
    view.rerender(composition(true))
    expect(accepted.filter((name) => name === 'clinic_profile_viewed')).toHaveLength(2)
    expect(sdk.get_session_id()).toBe(session)
  })

  it('retains consent after the real patient login form requests navigation and refresh', async () => {
    const Login = await import('@/components/organisms/Auth/LoginForm')
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { ClinicDetailClientAdapter } = await import('../../fixtures/ClinicDetailCopyFixture')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
    const { clinicDetailFixture } = await import('@/stories/fixtures/clinicDetail')

    const { default: sdk } = await import('posthog-js')
    const accepted: string[] = []
    sdk.on('eventCaptured', (event) => accepted.push(event.event))
    const loginHandler = vi.fn(async () => ({
      success: true as const,
      user: { id: 'synthetic-patient', email: 'synthetic@example.test', userType: 'patient' as const },
      redirectUrl: '/clinics',
    }))
    const consent = <CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />
    const view = render(
      <>
        {consent}
        <Login.Root userTypes="patient" loginHandler={loginHandler}>
          <Login.Form>
            <Login.EmailField />
            <Login.PasswordField />
            <Login.SubmitButton>Sign in</Login.SubmitButton>
          </Login.Form>
        </Login.Root>
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    const session = sdk.get_session_id()
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'synthetic@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Synthetic-test-only' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    })
    expect(loginHandler).toHaveBeenCalledOnce()
    expect(router.push).toHaveBeenCalledWith('/clinics')
    expect(router.refresh).toHaveBeenCalled()
    view.rerender(
      <>
        {consent}
        <ClinicDetailClientAdapter data={clinicDetailFixture} />
      </>,
    )
    expect(sdk.get_session_id()).toBe(session)
    expect(accepted.filter((name) => name === 'clinic_profile_viewed')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Accept all' })).toBeNull()
  })

  it.each(['declined', 'version_changed', 'persistence_failed'] as const)(
    'closes the real SDK gate for %s consent',
    async (failure) => {
      const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
      const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
      const api = await import('@/posthog/client-api')
      const { default: sdk } = await import('posthog-js')
      const accepted: string[] = []
      sdk.on('eventCaptured', (event) => accepted.push(event.event))
      const view = render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
      if (failure === 'persistence_failed') vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
      fireEvent.click(screen.getByRole('button', { name: failure === 'declined' ? 'Reject all' : 'Accept all' }))
      if (failure === 'version_changed') {
        expect(sdk.get_session_id()).toBeTypeOf('string')
        view.rerender(
          <CookieConsentClientAdapter
            config={{
              ...DEFAULT_COOKIE_CONSENT_CONFIG,
              consentVersion: DEFAULT_COOKIE_CONSENT_CONFIG.consentVersion + 1,
            }}
            initialConsent={null}
          />,
        )
      }
      expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(false)
      expect(api.getPostHogBrowserDiagnostics().sessionAvailable).toBe(false)
      expect(accepted.filter((name) => name === 'clinic_profile_viewed')).toEqual([])
    },
  )

  it('exposes only consent and SDK booleans with a fixed reason for browser inspection', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
    const { default: sdk } = await import('posthog-js')
    const sessionRead = vi.spyOn(sdk, 'get_session_id')
    const view = render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
    const read = () =>
      JSON.parse(
        view.container.querySelector('[data-analytics-diagnostics]')!.getAttribute('data-analytics-diagnostics')!,
      )
    expect(read()).toEqual({
      cookieValid: false,
      analyticsAllowed: false,
      sdkReady: false,
      sessionAvailable: false,
      reason: 'cookie_invalid',
    })
    expect(sessionRead).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(read()).toEqual({
      cookieValid: true,
      analyticsAllowed: true,
      sdkReady: true,
      sessionAvailable: true,
      reason: 'ready',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }))
    expect(read()).toEqual({
      cookieValid: true,
      analyticsAllowed: false,
      sdkReady: false,
      sessionAvailable: false,
      reason: 'consent_required',
    })
  })

  it.each([true, false])('logout preserves consent=%s while clearing identity', async (consent) => {
    const api = await import('@/posthog/client-api')
    const { default: sdk } = await import('posthog-js')
    api.setPostHogAnalyticsConsent(true)
    const oldIdentity = sdk.get_distinct_id()
    api.setPostHogAnalyticsConsent(consent)
    api.resetPostHogBrowserIdentity()
    expect(sdk.get_distinct_id()).not.toBe(oldIdentity)
    expect(sdk.has_opted_in_capturing()).toBe(consent)
    expect(sdk.has_opted_out_capturing()).toBe(!consent)
    expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(consent)
  })

  it.each([false, true])(
    'submits authenticated=%s without analytics identifiers regardless of consent',
    async (authenticated) => {
      const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
      const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
      const { submitClinicContactRequest } = await import('@/features/clinicDetail/contactRequest')

      const { default: sdk } = await import('posthog-js')
      const requests: { endpoint: string; payload: Record<string, unknown> }[] = []
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        requests.push({ endpoint: String(input), payload: JSON.parse(String(init?.body)) })
        return new Response(
          JSON.stringify(
            authenticated
              ? { id: 'synthetic-inquiry' }
              : {
                  status: 'saved-not-sent',
                  reference: 'd2a4b456-80eb-4f3d-a6bf-6c8fe8106b9a',
                  expiresAt: '2026-11-14T12:00:00.000Z',
                },
          ),
          { status: 200 },
        )
      })
      const request = {
        clinicId: '42',
        doctorId: '7',
        idempotencyKey: 'synthetic-request',
        message: 'Synthetic request.',
        consent: true,
      }
      render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
      await submitClinicContactRequest(request, authenticated)
      expect(requests[0]?.payload).not.toHaveProperty('session_id')
      fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
      const session = sdk.get_session_id()
      expect(session).toBeTypeOf('string')
      await submitClinicContactRequest(request, authenticated)
      expect(requests[1]).toEqual({
        endpoint: authenticated ? '/api/patient/inquiries' : '/api/patient/inquiry-preparations',
        payload: request,
      })
      fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))
      fireEvent.click(screen.getByRole('button', { name: 'Reject all' }))
      await submitClinicContactRequest(request, authenticated)
      expect(requests[2]?.payload).not.toHaveProperty('session_id')
    },
  )

  it('keeps consent through a refreshed authenticated profile and submits a direct doctor choice with a required phone', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { ClinicDetailClientAdapter } = await import('../../fixtures/ClinicDetailCopyFixture')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')
    const { clinicDetailFixture } = await import('@/stories/fixtures/clinicDetail')

    const { default: sdk } = await import('posthog-js')
    const events: string[] = []
    sdk.on('eventCaptured', (event) => events.push(event.event))
    const view = render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    const session = sdk.get_session_id()
    const inquiryCreation = {
      kind: 'authenticated' as const,
      loginHref: '/login/patient',
      account: {
        id: '17',
        firstName: 'Synthetic',
        lastName: 'Patient',
        email: 'synthetic@example.test',
        phoneNumber: '',
      },
    }
    const doctor = clinicDetailFixture.doctors[0]!
    const composition = () => (
      <>
        <CookieConsentClientAdapter
          config={{ ...DEFAULT_COOKIE_CONSENT_CONFIG, categories: [...DEFAULT_COOKIE_CONSENT_CONFIG.categories] }}
          initialConsent={null}
        />
        <ClinicDetailClientAdapter
          data={{ ...clinicDetailFixture, doctors: [doctor] }}
          inquiryCreation={inquiryCreation}
        />
      </>
    )
    view.rerender(composition())
    view.rerender(composition())
    expect(sdk.get_session_id()).toBe(session)
    expect(events.filter((name) => name === 'clinic_profile_viewed')).toHaveLength(1)
    const form = within(screen.getByRole('form', { name: 'Clinic appointment request' }))
    const doctorPicker = form.getByRole('combobox', { name: 'Doctor' })
    fireEvent.click(doctorPicker)
    const options = screen.getByRole('dialog', { name: 'Search doctor options' })
    fireEvent.click(within(options).getByRole('option', { name: doctor.name }))
    expect(doctorPicker).toHaveTextContent(doctor.name)
    fireEvent.change(form.getByRole('textbox', { name: 'Phone Number' }), { target: { value: '+49 30 123456' } })
    fireEvent.change(form.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'Synthetic inquiry for testing.' },
    })
    fireEvent.click(form.getByRole('checkbox'))
    const requests: { endpoint: string; payload: Record<string, unknown> }[] = []
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      requests.push({ endpoint: String(input), payload: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify({ inquiry: { id: 'synthetic-inquiry' } }), { status: 200 })
    })
    await act(async () => fireEvent.click(form.getByRole('button', { name: 'Send inquiry' })))
    expect(requests).toHaveLength(1)
    expect(requests[0]?.endpoint).toBe('/api/patient/inquiries')
    expect(requests[0]?.payload).toMatchObject({
      doctorId: 'doctor-1',
      phoneNumber: '+49 30 123456',
    })
    expect(requests[0]?.payload).not.toHaveProperty('email')
    expect(sdk.get_session_id()).toBe(session)
  })

  it('restores the current accepted cookie on remount without withdrawing consent or changing the session', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { DEFAULT_COOKIE_CONSENT_CONFIG } = await import('@/features/cookieConsent')

    const { readCookieConsentFromDocument } = await import('@/features/cookieConsent/cookie')
    const { postHogBrowserEvents } = await import('@/posthog/client-api')
    const { default: sdk } = await import('posthog-js')
    const view = render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    const consent = readCookieConsentFromDocument(DEFAULT_COOKIE_CONSENT_CONFIG.consentVersion)
    const session = sdk.get_session_id()
    view.unmount()
    render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={null} />)
    expect(consent?.choice).toBe('accepted')
    expect(readCookieConsentFromDocument(DEFAULT_COOKIE_CONSENT_CONFIG.consentVersion)).toEqual(consent)
    expect(sdk.get_session_id()).toBe(session)

    const deliveredEvents: { event?: string }[] = []
    vi.mocked(fetch).mockImplementation(async (_input, init) => {
      const body = init?.body
      const json = body instanceof ArrayBuffer ? gunzipSync(new Uint8Array(body)).toString() : body
      if (typeof json === 'string' && json.startsWith('{')) {
        const payload = JSON.parse(json) as { batch?: { event: string }[]; event?: string }
        deliveredEvents.push(...(payload.batch ?? [payload]))
      }
      return new Response('{}', { status: 200 })
    })

    postHogBrowserEvents.clinicProfileViewed(profile)
    await act(async () => vi.advanceTimersByTimeAsync(10_000))

    expect(deliveredEvents.filter(({ event }) => event === 'clinic_profile_viewed')).toHaveLength(1)
  })

  it('restores accepted consent through the real consent controller', async () => {
    const { CookieConsentClientAdapter } = await import('@/features/cookieConsent/CookieConsentClientAdapter.client')
    const { DEFAULT_COOKIE_CONSENT_CONFIG, createCookieConsentState } = await import('@/features/cookieConsent')
    const { writeCookieConsentToDocument } = await import('@/features/cookieConsent/cookie')
    const api = await import('@/posthog/client-api')
    const acceptedConsent = createCookieConsentState({
      choice: 'accepted',
      categories: { analytics: true },
      version: DEFAULT_COOKIE_CONSENT_CONFIG.consentVersion,
    })
    writeCookieConsentToDocument(acceptedConsent)
    render(<CookieConsentClientAdapter config={DEFAULT_COOKIE_CONSENT_CONFIG} initialConsent={acceptedConsent} />)
    expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(true)
  })

  it('keeps capture closed when both SDK consent stores are unavailable', async () => {
    const api = await import('@/posthog/client-api')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('synthetic storage failure')
    })
    vi.spyOn(document, 'cookie', 'get').mockImplementation(() => {
      throw new Error('synthetic storage failure')
    })
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      throw new Error('synthetic storage failure')
    })
    expect(api.setPostHogAnalyticsConsent(true)).toBe(false)
    expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(false)
    expect(api.getPostHogBrowserDiagnostics().sessionAvailable).toBe(false)
  })

  it('retains a final token-specific opt-out after withdrawal', async () => {
    const api = await import('@/posthog/client-api')
    const { default: sdk } = await import('posthog-js')
    api.setPostHogAnalyticsConsent(true)
    api.setPostHogAnalyticsConsent(false)
    expect(sdk.has_opted_out_capturing()).toBe(true)
  })

  it('does not persist SDK consent before initialization', async () => {
    const api = await import('@/posthog/client-api')

    api.setPostHogAnalyticsConsent(false)
    api.resetPostHogBrowserIdentity()

    expect(localStorage.getItem('__ph_opt_in_out_')).toBeNull()
    expect(api.postHogBrowserEvents.clinicProfileViewed(profile)).toBe(false)
  })
})
