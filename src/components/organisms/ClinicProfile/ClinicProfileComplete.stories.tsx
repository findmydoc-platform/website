import * as React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ClinicContactRequestError, type ClinicDetailData } from '@/features/clinicDetail/contracts'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'
import { clinicDetailFixture } from '@/stories/fixtures/clinicDetail'
import { getStoryImageSrc } from '@/stories/fixtures/assets'
import doctorPortraitOne from '@/endpoints/seed/assets/demo/generated/doctors/seed-doctor-portrait-dental-female-1.webp'
import doctorPortraitTwo from '@/endpoints/seed/assets/demo/generated/doctors/seed-doctor-portrait-dental-male-1.webp'
import doctorPortraitThree from '@/endpoints/seed/assets/demo/generated/doctors/seed-doctor-portrait-body-contouring-female-1.webp'
import { Header } from '@/components/templates/Header/Component'
import { Footer } from '@/components/templates/Footer/Component'
import { PublicAccountMenu } from '@/components/templates/Header/PublicAccountMenu'
import { headerData, footerData } from '@/stories/templates/fixtures'
import { normalizeHeaderNavItems, normalizeFooterNavGroups } from '@/utilities/normalizeNavItems'
import { buildOpenStreetMapEmbedHref } from '@/utilities/openStreetMap'
import { ClinicProfileComplete } from './ClinicProfileComplete'

type Scenario = 'guest' | 'signed-in' | 'reauthentication' | 'error' | 'pending'
type Ports = 'default' | 'copy-fails' | 'save-fails' | 'map-allowed'
const fallbackPortrait = { src: '/images/placeholders/doctor-neutral-placeholder.webp', alt: '' }
const demoPortraits = [doctorPortraitOne, doctorPortraitTwo, doctorPortraitThree].map(getStoryImageSrc)
const storyData: ClinicDetailData = {
  ...clinicDetailFixture,
  doctors: clinicDetailFixture.doctors.slice(0, 12).map((doctor, index) => ({
    ...doctor,
    image: demoPortraits[index] ? { src: demoPortraits[index], alt: '' } : fallbackPortrait,
  })),
  trust: { ...clinicDetailFixture.trust, reviewCount: clinicDetailFixture.reviews.totalCount },
}
const guest: PatientInquiryCreationContext = { kind: 'guest' }
const signedIn: PatientInquiryCreationContext = {
  kind: 'authenticated',
  account: { firstName: 'Alex', lastName: 'Patient', email: 'alex@example.test', phoneNumber: '+49 12345678' },
  loginHref: '#',
}
const reauthentication: PatientInquiryCreationContext = { kind: 'reauthentication-required', loginHref: '#' }
function StoryPage({
  data,
  scenario,
  ports,
  mapEmbedHref,
}: {
  data: ClinicDetailData
  scenario: Scenario
  ports: Ports
  mapEmbedHref?: string
}) {
  const [saved, setSaved] = React.useState(false)
  const [saveError, setSaveError] = React.useState('')
  const attempts = React.useRef(0)
  React.useEffect(() => {
    const preventNavigation = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
    }
    document.addEventListener('click', preventNavigation, true)
    return () => document.removeEventListener('click', preventNavigation, true)
  }, [])
  const submit = React.useCallback(async () => {
    attempts.current += 1
    if (scenario === 'pending') return new Promise<{ id: string }>(() => {})
    if (scenario === 'error' && attempts.current === 1)
      throw new ClinicContactRequestError('The simulated request failed. Try again.', false)
    return scenario === 'guest'
      ? { id: 'storybook', preparation: { reference: 'storybook', expiresAt: '2027-01-08T12:00:00Z' } }
      : { id: 'storybook' }
  }, [scenario])
  return (
    <div
      className="bg-site-canvas"
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest('a')) event.preventDefault()
      }}
    >
      <Header
        navItems={normalizeHeaderNavItems(headerData)}
        rightActions={<PublicAccountMenu state={{ kind: 'guest' }} />}
      />
      <ClinicProfileComplete
        data={data}
        inquiryCreation={scenario === 'reauthentication' ? reauthentication : scenario === 'guest' ? guest : signedIn}
        onSubmitContactRequest={submit}
        favorite={{
          isPatient: true,
          saved,
          error: saveError,
          onToggle: () => {
            if (ports === 'save-fails') setSaveError('Saving failed. Please try again.')
            else setSaved((value) => !value)
          },
          onSignIn: () => {},
        }}
        share={{
          url: 'https://example.test/clinic',
          onCopy: async () => {
            if (ports === 'copy-fails') throw new Error('Copy failed')
          },
        }}
        inquiryNotice={
          <p role="note" className="mb-6 rounded-lg bg-muted p-3 text-sm">
            Storybook simulation. No inquiry is sent or saved.
          </p>
        }
        map={
          ports === 'map-allowed'
            ? { allowed: true, embedHref: mapEmbedHref ?? buildOpenStreetMapEmbedHref(data.location) }
            : { allowed: false }
        }
      />
      <Footer footerGroups={normalizeFooterNavGroups(footerData)} />
    </div>
  )
}
const meta = {
  title: 'Domain/Clinic/Organisms/ClinicProfileComplete',
  component: StoryPage,
  args: { data: storyData, scenario: 'guest', ports: 'default' },
  argTypes: {
    scenario: { control: 'select', options: ['guest', 'signed-in', 'reauthentication', 'error', 'pending'] },
    ports: { control: 'select', options: ['default', 'copy-fails', 'save-fails', 'map-allowed'] },
  },
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs', 'domain:clinic', 'layer:organism', 'status:experimental', 'used-in:route:/clinics/[slug]'],
} satisfies Meta<typeof StoryPage>
export default meta
type Story = StoryObj<typeof meta>

async function choose(canvas: ReturnType<typeof within>, label: string, name: string) {
  const trigger = canvas.getByRole('combobox', { name: label })
  await userEvent.click(trigger)
  const popup = within(document.body)
  const search = popup.getByRole('combobox', { name: `Search ${label.toLowerCase()} options` })
  await expect(search).toHaveFocus()
  await userEvent.type(search, name)
  await userEvent.click(popup.getAllByRole('option', { name })[0]!)
  await expect(trigger).toHaveFocus()
}

export const Full: Story = { args: { ports: 'map-allowed' } }

export const DoctorPortraitFallback: Story = {
  args: {
    data: {
      ...storyData,
      doctors: [{ ...storyData.doctors[0]!, image: fallbackPortrait }, ...storyData.doctors.slice(1)],
    },
  },
}

export const SaveFromInquiryCard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const card = canvas.queryByRole('complementary', { name: 'Plan your inquiry' })
    if (!card) return
    const asideSave = within(card).getByRole('button', { name: 'Save clinic for later' })
    await userEvent.click(asideSave)
    await expect(asideSave).toHaveFocus()
    await expect(canvas.getByRole('button', { name: 'Saved', pressed: true })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Saved', pressed: true }))
    await expect(within(card).getByRole('button', { name: 'Save clinic for later', pressed: false })).toBeVisible()
  },
}

export const LongSelections: Story = {
  args: {
    data: {
      ...storyData,
      treatments: [
        {
          ...storyData.treatments[0]!,
          name: 'Comprehensive preventive consultation and follow-up assessment',
          priceFrom: 120.5,
        },
        { id: 'without-price', name: 'Specialist consultation and review of previous treatment' },
      ],
      doctors: [
        { ...storyData.doctors[0]!, name: 'Dr. Alexandra Katharina Elisabeth von Hardenberg' },
        storyData.doctors[1]!,
      ],
    },
  },
}

export const SelectionSync: Story = {
  args: {
    data: {
      ...storyData,
      treatments: [{ ...storyData.treatments[0]!, priceFrom: 0 }, ...storyData.treatments.slice(1)],
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const treatment = args.data.treatments[0]!
    await choose(canvas, 'Treatment', treatment.name)
    await expect(canvas.getByRole('combobox', { name: 'Treatment' })).toHaveTextContent(treatment.name)
    const summary = canvas.queryByRole('complementary', { name: 'Plan your inquiry' })
    if (summary) await expect(within(summary).getByText('From €0')).toBeVisible()
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    await expect(
      await canvas.findByRole('button', { name: `${treatment.name}, selected for your inquiry` }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(canvas.getByRole('tab', { name: /doctors/i }))
    const doctor = args.data.doctors[0]!
    const profile = await canvas.findByRole('button', { name: `View profile for ${doctor.name}` })
    await userEvent.click(profile)
    const dialog = within(await within(document.body).findByRole('dialog', { name: doctor.name }))
    await userEvent.click(dialog.getByRole('button', { name: 'Choose for inquiry' }))
    await expect(profile).toHaveFocus()
    await userEvent.click(profile)
    const openedAgain = within(await within(document.body).findByRole('dialog', { name: doctor.name }))
    await expect(openedAgain.getByText('Selected for your inquiry')).toBeVisible()
    await expect(openedAgain.queryByRole('button', { name: 'Choose for inquiry' })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect(profile).toHaveFocus()
    if (summary) {
      const choices = within(summary)
      await userEvent.click(choices.getByRole('button', { name: 'Remove treatment selection' }))
      await expect(choices.getByRole('button', { name: 'Choose a treatment' })).toHaveFocus()
      await expect(choices.getByText(doctor.name)).toBeVisible()
      await expect(choices.queryByText('From €0')).not.toBeInTheDocument()
    }
  },
}
export const Sparse: Story = {
  args: {
    data: {
      ...storyData,
      doctors: [],
      treatments: [],
      galleryImages: [],
      description: '',
      location: {},
      reviews: { totalCount: 0, items: [] },
      trust: { ...storyData.trust, reviewCount: 0, ratingValue: null },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('form', { name: 'Clinic appointment request' })).not.toBeInTheDocument()
    await expect(canvas.queryByRole('button', { name: 'Make an inquiry' })).not.toBeInTheDocument()
  },
}
export const MapAllowed: Story = { args: { ports: 'map-allowed' } }
export const MapKeyboard: Story = {
  args: { ports: 'map-allowed', mapEmbedHref: 'about:blank' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: /^View location$/ })
    await userEvent.click(trigger)
    await expect(within(document.body).getByRole('heading', { name: /location of/i })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}
export const VerificationPanelNavigation: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const verification = canvas.getByRole('button', { name: /^Verification\b/i })
    await userEvent.click(verification)
    const dialog = within(await within(document.body).findByRole('dialog'))
    const accreditationLink = dialog.getByRole('button', { name: /explore accreditations/i })
    await userEvent.click(accreditationLink)
    const list = await dialog.findByRole('list')
    await expect(within(list).getByText(args.data.trust.accreditations[0]!)).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: 'Back' }))
    await expect(accreditationLink).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(verification).toHaveFocus()
  },
}
export const CopyFailure: Story = { args: { ports: 'copy-fails' } }
export const SaveFailure: Story = { args: { ports: 'save-fails' } }
export const SinglePhoto: Story = {
  args: { data: { ...storyData, galleryImages: storyData.galleryImages.slice(0, 1) } },
}
export const FailedPhoto: Story = {
  args: {
    data: {
      ...storyData,
      galleryImages: [
        { id: 'unavailable', src: '/missing-storybook-photo.jpg', alt: 'Unavailable clinic photo' },
        storyData.galleryImages[0]!,
      ],
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'View all photos' })
    await userEvent.click(trigger)
    const dialog = within(await within(document.body).findByRole('dialog'))
    const status = dialog.getByRole('status')
    await waitFor(() => expect(status).toBeVisible())
    await waitFor(() => expect(status).toHaveTextContent(/escape/i))
    await userEvent.click(dialog.getByRole('button', { name: 'Next photo' }))
    await expect(await dialog.findByRole('img', { name: args.data.galleryImages[1]!.alt })).toBeVisible()
    await expect(status).not.toHaveTextContent(/escape/i)
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}
export const SignedIn: Story = { args: { scenario: 'signed-in' } }
export const Reauthentication: Story = { args: { scenario: 'reauthentication' } }
export const Retry: Story = { args: { scenario: 'error' } }
export const Pending: Story = { args: { scenario: 'pending' } }

export const GuestInquiry: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const message = canvas.getByRole('textbox', { name: 'Message' })
    const messageText = 'Please contact me about the options.'
    await userEvent.type(message, messageText)
    await expect(message).toHaveAccessibleDescription(`${messageText.length} / 3000 characters`)
    await userEvent.type(canvas.getByRole('textbox', { name: 'First Name' }), 'Alex')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Last Name' }), 'Patient')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Phone Number' }), '+49 12345678')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'alex@example.test')
    const checks = canvas.getAllByRole('checkbox')
    for (const check of checks) await userEvent.click(check)
    const submit = canvas.getByRole('button', { name: 'Save inquiry and create account' })
    await userEvent.click(submit)
    await expect(canvas.getByRole('combobox', { name: 'Treatment' })).toHaveAttribute('aria-invalid', 'true')
    await choose(canvas, 'Treatment', args.data.treatments[0]!.name)
    await userEvent.click(submit)
    await expect(await canvas.findByRole('button', { name: 'Inquiry saved, not sent' })).toBeDisabled()
  },
}
export const SignedInRetry: Story = {
  args: { scenario: 'error' },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await choose(canvas, 'Doctor', args.data.doctors[0]!.name)
    await userEvent.type(canvas.getByRole('textbox', { name: 'Message' }), 'Please contact me about the options.')
    await userEvent.click(canvas.getByRole('checkbox'))
    const submit = canvas.getByRole('button', { name: 'Submit Contact Request' })
    await userEvent.click(submit)
    await expect(await canvas.findByRole('alert')).toBeVisible()
    await userEvent.click(submit)
    await expect(await canvas.findByRole('button', { name: 'Request sent' })).toBeDisabled()
  },
}

export const PickerKeyboard: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('combobox', { name: 'Treatment' })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    const search = within(document.body).getByRole('combobox', { name: 'Search treatment options' })
    await expect(search).toHaveFocus()
    await userEvent.type(search, 'nonexistent option')
    await userEvent.click(within(document.body).getByRole('button', { name: 'Clear search' }))
    await expect(search).toHaveValue('')
    await expect(search).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()

    for (const [label, choices] of [
      ['Treatment', args.data.treatments],
      ['Doctor', args.data.doctors],
    ] as const) {
      const name = choices.at(-1)!.name
      await choose(canvas, label, name)
      const picker = canvas.getByRole('combobox', { name: label })
      await userEvent.keyboard('{Enter}')
      const searchLabel = `Search ${label.toLowerCase()} options`
      const popup = within(await within(document.body).findByRole('dialog', { name: searchLabel }))
      const reopened = popup.getByRole('combobox', { name: searchLabel })
      await expect(reopened).toHaveFocus()
      const list = popup.getByRole('listbox')
      const activeChoice = await popup.findByRole('option', { name, selected: true })
      await expect(reopened).toHaveAttribute('aria-activedescendant', activeChoice.id)
      await waitFor(() => {
        const listBounds = list.getBoundingClientRect()
        const optionBounds = activeChoice.getBoundingClientRect()
        expect(optionBounds.top).toBeGreaterThanOrEqual(listBounds.top - 1)
        expect(optionBounds.top).toBeLessThan(listBounds.bottom)
      })
      await userEvent.keyboard('{ArrowUp}')
      const adjacent = await popup.findByRole('option', { name: choices.at(-2)!.name, selected: true })
      await expect(reopened).toHaveAttribute('aria-activedescendant', adjacent.id)
      await userEvent.keyboard('{ArrowDown}{Enter}')
      await expect(picker).toHaveFocus()
      await expect(picker).toHaveTextContent(name)

      await userEvent.keyboard('{Enter}')
      const filteredPopup = within(await within(document.body).findByRole('dialog', { name: searchLabel }))
      const filteredSearch = filteredPopup.getByRole('combobox', { name: searchLabel })
      await userEvent.type(filteredSearch, 'nonexistent option')
      await waitFor(() => {
        expect(filteredPopup.queryAllByRole('option')).toHaveLength(0)
        expect(filteredSearch).not.toHaveAttribute('aria-activedescendant')
      })
      await userEvent.clear(filteredSearch)
      await userEvent.type(filteredSearch, choices[0]!.name)
      const filteredChoice = await filteredPopup.findByRole('option', { name: choices[0]!.name, selected: true })
      await expect(filteredSearch).toHaveAttribute('aria-activedescendant', filteredChoice.id)
      await userEvent.keyboard('{Escape}')
      await expect(picker).toHaveFocus()
      await expect(picker).toHaveTextContent(name)
    }
  },
}

export const OverviewNavigation: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const review = args.data.reviews.items[0]!
    if (review.kind !== 'text') throw new Error('Expected a text review')
    await expect(within(canvas.getByRole('tabpanel', { name: 'Overview' })).getByText(review.comment)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Read reviews' }))
    const reviews = await within(document.body).findByRole('dialog', { name: 'Patient experiences' })
    await waitFor(() => expect(reviews).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await expect(canvas.getByRole('button', { name: 'Read reviews' })).toHaveFocus()
    await expect(canvas.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    const information = canvas.getByRole('button', { name: 'All clinic information' })
    await userEvent.click(information)
    const details = within(document.body).getByRole('dialog')
    await waitFor(() => expect(details).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await expect(information).toHaveFocus()
  },
}

export const LocationFromDirectory: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('tab', { name: /doctors/i }))
    await canvas.findByRole('tabpanel', { name: /doctors/i })
    await userEvent.click(canvas.getByRole('button', { name: /view location/i }))
    const heading = await canvas.findByRole('heading', { name: 'Location' })
    await waitFor(() => expect(heading).toHaveFocus())
    await waitFor(() => expect(heading.getBoundingClientRect().top).toBeLessThan(window.innerHeight / 2))
    await expect(canvas.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
  },
}

export const TabDuringScroll: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const overview = canvas.getByRole('tab', { name: 'Overview' })
    const treatments = canvas.getByRole('tab', { name: /treatments/i })
    overview.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(treatments).toHaveFocus()
    await userEvent.tab()
    await userEvent.tab({ shift: true })
    await expect(overview).toHaveFocus()
    window.scrollTo({ top: 1600, behavior: 'instant' })
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    treatments.focus({ preventScroll: true })
    await userEvent.keyboard('{Enter}{Tab}')
    await expect(await canvas.findByRole('searchbox', { name: 'Search treatments' })).toHaveFocus()
  },
}

export const DirectoryPanelBack: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'View all treatments' })
    const treatment = args.data.treatments[0]!
    await userEvent.click(trigger)
    const panel = within(await within(document.body).findByRole('dialog'))
    const search = panel.getByRole('searchbox', { name: /search treatments/i })
    await userEvent.type(search, treatment.name)
    const detail = panel.getByRole('button', { name: `Treatment details for ${treatment.name}` })
    await userEvent.click(detail)
    await expect(panel.getByRole('heading', { name: treatment.name })).toHaveFocus()
    await userEvent.click(panel.getByRole('button', { name: 'Back' }))
    await expect(search).toHaveValue(treatment.name)
    await expect(detail).toHaveFocus()
    await userEvent.click(detail)
    await expect(panel.getByRole('link', { name: 'Compare clinics for this treatment' })).toHaveAttribute(
      'href',
      treatment.comparisonLink?.href,
    )
    await userEvent.click(panel.getByRole('button', { name: 'Choose treatment & inquire' }))
    const heading = canvas.getByRole('heading', { name: 'Contact the clinic' })
    await waitFor(() => expect(heading).toHaveFocus())
    await expect(heading.getBoundingClientRect().bottom).toBeLessThan(window.innerHeight)
    await expect(canvas.getByRole('combobox', { name: 'Treatment' })).toHaveTextContent(treatment.name)
  },
}
