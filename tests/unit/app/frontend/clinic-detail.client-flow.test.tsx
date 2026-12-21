import React from 'react'
import '@testing-library/jest-dom'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getClinicProfileCopyInput } from '@/stories/fixtures/clinicProfileCopy'
import { ClinicDetailClientAdapter } from '../../../fixtures/ClinicDetailCopyFixture'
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
  vi.unstubAllEnvs()
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'canShare')
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('ClinicDetailClientAdapter flow', () => {
  it.each([
    { locale: 'de', action: 'Teilen', title: 'Klinik teilen', path: '/clinics/berlin-health-clinic' },
    { locale: 'en', action: 'Share', title: 'Share clinic', path: '/en/clinics/berlin-health-clinic' },
  ] as const)('shares only the localized public clinic profile in $locale', async ({ locale, action, title, path }) => {
    const share = vi.fn(async () => {})
    const canShare = vi.fn(() => true)
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare })
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://findmydoc.eu')
    const clinicName = 'Example Share Clinic'
    const copyInput = getClinicProfileCopyInput(locale)
    render(
      <ClinicDetailClientAdapter
        data={{ ...clinicDetailFixture, clinicName }}
        locale={locale}
        copyInput={{
          ...copyInput,
          overview: {
            ...copyInput.overview,
            overview: { ...copyInput.overview.overview, aboutFor: `${locale} runtime profile for {clinic}` },
          },
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: action }))
    const menu = within(await screen.findByRole('dialog', { name: title }))
    fireEvent.click(menu.getByRole('button', { name: action }))

    const payload = { url: `https://findmydoc.eu${path}`, text: `${locale} runtime profile for ${clinicName}` }
    expect(canShare).toHaveBeenCalledWith(payload)
    expect(share).toHaveBeenCalledExactlyOnceWith(payload)
  })

  it('limits choices to matching doctors and keeps the query and focus while comparing all doctors', () => {
    const [first, second] = clinicDetailFixture.doctors
    const treatments = [
      { id: 'a', name: 'Treatment A', doctorIds: [first!.id] },
      { id: 'b', name: 'Treatment B', doctorIds: [second!.id] },
    ]
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, doctors: [first!, second!], treatments }} />)
    const form = within(screen.getByRole('form'))
    const treatment = form.getByRole('combobox', { name: 'Treatment' })
    const doctor = form.getByRole('combobox', { name: 'Doctor' })
    fireEvent.click(treatment)
    fireEvent.click(screen.getByRole('option', { name: 'Treatment A' }))
    fireEvent.click(doctor)
    const panel = within(screen.getByRole('dialog'))
    expect(panel.getAllByRole('option')).toHaveLength(1)
    const search = panel.getByRole('combobox')
    fireEvent.change(search, { target: { value: second!.name } })
    const toggle = panel.getByRole('button', { name: 'Meet all doctors' })
    toggle.focus()
    fireEvent.click(toggle)
    expect(toggle).toHaveFocus()
    expect(search).toHaveValue(second!.name)
    expect(panel.getByRole('option', { name: second!.name })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(toggle)
    expect(toggle).toHaveFocus()
    expect(panel.queryAllByRole('option')).toHaveLength(0)
    fireEvent.change(search, { target: { value: '' } })
    fireEvent.click(panel.getByRole('option', { name: first!.name }))
    fireEvent.click(treatment)
    const offers = within(screen.getByRole('dialog'))
    expect(offers.getAllByRole('option')).toHaveLength(1)
    fireEvent.click(offers.getByRole('button', { name: 'View all treatments' }))
    const offerSearch = offers.getByRole('combobox')
    fireEvent.change(offerSearch, { target: { value: 'Trmnt' } })
    expect(offers.queryAllByRole('option')).toHaveLength(0)
    fireEvent.change(offerSearch, { target: { value: 'Treatment A' } })
    fireEvent.click(offers.getByRole('button', { name: 'Show matching treatments' }))
    expect(offerSearch).toHaveValue('Treatment A')
    expect(offers.getAllByRole('option')).toHaveLength(1)
    fireEvent.click(offers.getByRole('button', { name: 'View all treatments' }))
    fireEvent.change(offerSearch, { target: { value: '' } })
    fireEvent.click(offers.getByRole('option', { name: 'Treatment B' }))
    expect(doctor).not.toHaveTextContent(first!.name)
    expect(doctor).toHaveAccessibleDescription(expect.stringContaining(first!.name))
    expect(doctor).toHaveAccessibleDescription(expect.stringContaining('Treatment B'))
  })

  it('reconciles specialties only on a new treatment and keeps the doctor search', () => {
    const doctors = [
      { ...clinicDetailFixture.doctors[0]!, name: 'Dr. Care', specialty: 'Dental care' },
      { ...clinicDetailFixture.doctors[1]!, name: 'Dr. View', specialty: 'Eye care' },
    ]
    const treatments = [
      { id: 'a', name: 'Treatment A', doctorIds: [doctors[0]!.id] },
      { id: 'b', name: 'Treatment B', doctorIds: [doctors[1]!.id] },
    ]
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, doctors, treatments }} />)
    fireEvent.click(screen.getByRole('tab', { name: /Doctors/ }))
    const directory = within(screen.getByRole('tabpanel'))
    const search = directory.getByRole('searchbox')
    const category = directory.getByRole('combobox')
    fireEvent.change(search, { target: { value: 'Dr.' } })
    fireEvent.change(category, { target: { value: 'Eye care' } })
    const treatment = screen.getByRole('combobox', { name: 'Treatment' })
    fireEvent.click(treatment)
    fireEvent.click(screen.getByRole('option', { name: 'Treatment B' }))
    expect(category).toHaveValue('Eye care')
    fireEvent.click(treatment)
    fireEvent.click(screen.getByRole('option', { name: 'Treatment A' }))
    expect(category).toHaveValue('all')
    expect(search).toHaveValue('Dr.')
    expect(directory.getByRole('article')).toHaveTextContent('Dr. Care')
  })

  it('preserves directory filters and a valid choice through a conflicting profile and back', async () => {
    const doctors = [
      { ...clinicDetailFixture.doctors[0]!, name: 'Dr. Care', specialty: 'Dental care' },
      { ...clinicDetailFixture.doctors[1]!, name: 'Dr. View', specialty: 'Eye care' },
    ]
    const treatments = [
      { id: 'a', name: 'Treatment A', doctorIds: [doctors[0]!.id] },
      { id: 'b', name: 'Treatment B', doctorIds: [doctors[1]!.id] },
    ]
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, doctors, treatments }} />)
    const treatment = screen.getByRole('combobox', { name: 'Treatment' })
    fireEvent.click(treatment)
    fireEvent.click(screen.getByRole('option', { name: 'Treatment A' }))
    fireEvent.click(screen.getByRole('button', { name: 'Meet all doctors' }))
    const panel = within(await screen.findByRole('dialog'))
    expect(panel.getAllByRole('article')).toHaveLength(1)
    const search = panel.getByRole('searchbox')
    const category = panel.getByRole('combobox')
    const toggle = panel.getByRole('button', { name: 'Meet all doctors' })
    fireEvent.click(toggle)
    fireEvent.change(search, { target: { value: 'View' } })
    fireEvent.change(category, { target: { value: 'Eye care' } })
    fireEvent.click(panel.getByRole('button', { name: 'View profile for Dr. View' }))
    fireEvent.click(panel.getByRole('button', { name: 'Change treatment' }))
    expect(panel.getByRole('article')).toHaveTextContent('Treatment B')
    fireEvent.click(panel.getByRole('button', { name: 'Back' }))
    fireEvent.click(panel.getByRole('button', { name: 'Back' }))
    fireEvent.click(toggle)
    expect(toggle).toHaveFocus()
    expect(search).toHaveValue('View')
    expect(category).toHaveValue('Eye care')
    expect(panel.queryAllByRole('article')).toHaveLength(0)
    expect(treatment).toHaveTextContent('Treatment A')
  })

  it('keeps both share and clipboard side effects out of the copy preview', async () => {
    const share = vi.fn(async () => {})
    const canShare = vi.fn(() => true)
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ClinicDetailClientAdapter data={clinicDetailFixture} preview />)

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    const menu = within(await screen.findByRole('dialog', { name: 'Share clinic' }))
    expect(menu.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
    await act(async () => fireEvent.click(menu.getByRole('button', { name: 'Copy link' })))

    expect(canShare).not.toHaveBeenCalled()
    expect(share).not.toHaveBeenCalled()
    expect(writeText).not.toHaveBeenCalled()
  })

  it.each(['missing', 'unsupported'])('keeps copying when native sharing is %s', async (support) => {
    if (support === 'unsupported') {
      Object.defineProperty(navigator, 'share', { configurable: true, value: vi.fn() })
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: vi.fn(() => false) })
    }
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://findmydoc.eu')
    render(<ClinicDetailClientAdapter data={clinicDetailFixture} />)

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    const menu = within(await screen.findByRole('dialog', { name: 'Share clinic' }))
    expect(menu.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
    await act(async () => fireEvent.click(menu.getByRole('button', { name: 'Copy link' })))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://findmydoc.eu/en/clinics/berlin-health-clinic')
    expect(menu.getByRole('status')).not.toBeEmptyDOMElement()
  })

  it.each([
    { errorName: 'AbortError', showManualLink: false },
    { errorName: 'DataError', showManualLink: true },
  ])('handles native share rejection with $errorName', async ({ errorName, showManualLink }) => {
    const share = vi.fn(async () => {
      throw new DOMException('Native share result', errorName)
    })
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    const writeText = vi.fn(async () => {
      throw new DOMException('Clipboard blocked', 'NotAllowedError')
    })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://findmydoc.eu')
    render(<ClinicDetailClientAdapter data={clinicDetailFixture} />)

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    const menu = within(await screen.findByRole('dialog', { name: 'Share clinic' }))
    await act(async () => fireEvent.click(menu.getByRole('button', { name: 'Share' })))
    expect(share).toHaveBeenCalledTimes(1)
    expect(writeText).not.toHaveBeenCalled()
    if (showManualLink) {
      expect(menu.getByRole('textbox')).toHaveValue('https://findmydoc.eu/en/clinics/berlin-health-clinic')
    } else {
      expect(menu.queryByRole('textbox')).not.toBeInTheDocument()
      expect(menu.getByRole('status')).toBeEmptyDOMElement()
    }

    await act(async () => fireEvent.click(menu.getByRole('button', { name: 'Copy link' })))
    expect(menu.getByRole('textbox')).toHaveValue('https://findmydoc.eu/en/clinics/berlin-health-clinic')
  })

  it('keeps the directory tabs available on a sparse public profile without offering inquiry submission', () => {
    render(
      <ClinicDetailClientAdapter
        data={{ ...clinicDetailFixture, doctors: [], treatments: [], reviews: { totalCount: 0, items: [] } }}
      />,
    )

    expect(screen.getAllByRole('tab')).toHaveLength(4)
    expect(screen.queryByRole('form', { name: 'Clinic appointment request' })).not.toBeInTheDocument()
  })

  it.each([
    { categories: ['Dental', 'Dental', 'Eyes', 'Skin', 'Ears'], expected: ['A', 'C', 'D', 'E'] },
    { categories: ['Dental', 'Dental', 'Dental', 'Eyes', 'Skin'], expected: ['A', 'D', 'E', 'B'] },
    { categories: ['Dental', 'Dental', 'Dental', 'Dental', 'Eyes'], expected: ['A', 'E', 'B', 'C'] },
    { categories: ['Dental', 'Dental', 'Dental', 'Dental', 'Dental'], expected: ['A', 'B', 'C', 'D'] },
    { categories: ['Dental', 'Dental', 'Eyes'], expected: ['A', 'C', 'B'] },
    { categories: [undefined, 'Dental', 'Dental', 'Eyes', 'Skin'], expected: ['B', 'D', 'E', 'A'] },
  ])('previews one offer per specialty before filling remaining places for $categories', ({ categories, expected }) => {
    const treatments = categories
      .map((category, index) => ({
        id: String(index),
        name: `Offer ${'ABCDE'[index]}`,
        category,
      }))
      .reverse()
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, treatments }} />)

    const overview = within(screen.getByRole('tabpanel'))
    const preview = overview.getAllByRole('button', { name: /Offer [A-E]/ })
    expect(preview).toHaveLength(expected.length)
    expected.forEach((letter, index) => expect(preview[index]).toHaveTextContent(`Offer ${letter}`))
  })

  it('previews distinct specialties even when their localized names coincide', () => {
    const treatments = [
      { id: '1', name: 'Alignerberatung', category: 'Zahnmedizin', specialtyId: 10 },
      { id: '2', name: 'Bisskorrektur', category: 'Zahnmedizin', specialtyId: 10 },
      { id: '3', name: 'Computergestützte Kronenanpassung', category: 'Zahnmedizin', specialtyId: 11 },
      { id: '4', name: 'Erweiterte Augenuntersuchung', category: 'Augenheilkunde', specialtyId: 12 },
      { id: '5', name: 'Hautkrebsvorsorge', category: 'Dermatologie', specialtyId: 13 },
    ]
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, treatments }} locale="de" />)

    const overview = within(screen.getByRole('tabpanel'))
    expect(overview.getByRole('button', { name: /Kronenanpassung/ })).toBeVisible()
  })

  it.each([
    { count: 4, action: 'Pick an offer' },
    { count: 5, action: 'Browse 5 offers' },
  ])('opens the full directory from an overview with $count public offers', async ({ count, action }) => {
    const treatments = clinicDetailFixture.treatments.slice(0, count)
    const input = getClinicProfileCopyInput('en')
    const copyInput = {
      ...input,
      overview: {
        ...input.overview,
        treatments: { ...input.overview.treatments, choose: 'Pick an offer', viewAllCount: 'Browse {count} offers' },
      },
    }
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, treatments }} copyInput={copyInput} />)

    fireEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: action }))
    const directory = within(await screen.findByRole('dialog'))
    expect(directory.getAllByRole('article')).toHaveLength(count)
  })

  it('names the English comparison link for the treatment it compares', async () => {
    const treatment = clinicDetailFixture.treatments[0]!
    render(<ClinicDetailClientAdapter data={{ ...clinicDetailFixture, treatments: [treatment] }} locale="en" />)

    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(treatment.name) })[0]!)
    const dialog = await screen.findByRole('dialog', { name: treatment.name })
    expect(
      within(dialog).getByRole('link', { name: 'Compare clinics for this treatment: Routine Checkup' }),
    ).toHaveAttribute('href', treatment.comparisonLink?.href)
  })

  it('localizes profile navigation and inquiry guidance together in German', () => {
    render(<ClinicDetailClientAdapter data={clinicDetailFixture} locale="de" />)

    expect(screen.getByRole('tab', { name: 'Übersicht' })).toBeVisible()
    const inquiry = within(screen.getByRole('form', { name: 'Klinikanfrage' }))
    expect(inquiry.getByRole('button', { name: 'Datenschutzhinweise' })).toBeVisible()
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

  it('updates the visible consent on a Copy refresh and asks for agreement to the updated wording', () => {
    const original = getClinicProfileCopyInput('en')
    const copyWithConsent = (consent: string) => ({
      ...original,
      inquiry: { ...original.inquiry, form: { ...original.inquiry.form, consent } },
    })
    const { rerender } = render(
      <ClinicDetailClientAdapter
        data={clinicDetailFixture}
        copyInput={copyWithConsent('Original synthetic consent')}
        consentEvidence="original-evidence"
      />,
    )
    const form = within(screen.getByRole('form'))
    const agreement = form.getByRole('checkbox', { name: /^Original synthetic consent/ })
    fireEvent.click(agreement)
    expect(agreement).toBeChecked()

    rerender(
      <ClinicDetailClientAdapter
        data={clinicDetailFixture}
        copyInput={copyWithConsent('Updated synthetic consent')}
        consentEvidence="updated-evidence"
      />,
    )
    expect(form.getByRole('checkbox', { name: /^Updated synthetic consent/ })).not.toBeChecked()
  })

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

  it('focuses the first patient sign-in link after a favorite session expires', async () => {
    global.fetch = vi.fn(async () => new Response(null, { status: 401 }))
    const loginHref = '/en/login/patient?next=%2Fen%2Fclinics%2Fberlin-health-clinic'
    render(
      <ClinicDetailClientAdapter
        data={clinicDetailFixture}
        favorite={{ isPatient: true, favoriteId: null, loginHref }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const [headerLink, inquiryLink] = await screen.findAllByRole('link', { name: 'Synthetic sign-in status' })
    await waitFor(() => expect(headerLink).toHaveFocus())
    expect(headerLink).toHaveAttribute('href', loginHref)
    expect(inquiryLink).toHaveAttribute('href', loginHref)
    expect(headerLink).not.toHaveAttribute('aria-pressed')
  })

  it('shows an expired-session response from the route adapter in the real contact form', async () => {
    global.fetch = vi
      .fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'INQUIRY_UNAUTHORIZED' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
      )
      .mockResolvedValueOnce(Response.json({ inquiry: { id: 'previous-inquiry' } }, { status: 201 }))

    render(
      <ClinicDetailClientAdapter
        data={{ ...clinicDetailFixture, doctors: clinicDetailFixture.doctors.slice(0, 1) }}
        inquiryCreation={{
          kind: 'authenticated',
          loginHref: '/en/login/patient?next=%2Fen',
          account: {
            id: '17',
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
      target: { value: 'First message.' },
    })
    fireEvent.click(contactForm.getByRole('checkbox'))
    fireEvent.click(contactForm.getByRole('button', { name: 'Send inquiry' }))
    const previousLink = await within(contactForm.getByRole('status')).findByRole('link')
    expect(previousLink).toHaveAttribute('href', '/en/patient/inquiries/previous-inquiry')
    fireEvent.change(contactForm.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'Please contact me.' },
    })
    fireEvent.click(contactForm.getByRole('button', { name: 'Send inquiry' }))

    const signIn = await contactForm.findByRole('link', { name: /^Sign in again/ })
    expect(signIn).toHaveAttribute('href', '/en/login/patient?next=%2Fen')
    expect(signIn).toHaveAttribute('target', '_blank')
    expect(previousLink).not.toBeInTheDocument()
    expect(contactForm.getByRole('textbox', { name: 'Message' })).toHaveValue('Please contact me.')
    expect(contactForm.getByRole('button', { name: 'Send inquiry' })).toBeEnabled()
    expect(global.fetch).toHaveBeenCalledWith('/api/patient/inquiries', expect.objectContaining({ method: 'POST' }))

    fireEvent.click(contactForm.getByRole('button', { name: /clear doctor/i }))
    fireEvent.click(contactForm.getByRole('button', { name: 'Send inquiry' }))

    const doctor = contactForm.getByRole('combobox', { name: 'Doctor' })
    expect(doctor).toHaveAttribute('aria-invalid', 'true')
    const selectionErrorId = doctor.getAttribute('aria-describedby')!.split(' ').at(-1)!
    const selectionError = document.getElementById(selectionErrorId)
    expect(selectionError).toBeVisible()
    expect(selectionError).not.toContainElement(signIn)
    expect(signIn).toBeVisible()
    expect(global.fetch).toHaveBeenCalledTimes(2)
  })
})
