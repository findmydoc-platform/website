import * as React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import {
  ClinicContactRequestError,
  type ClinicContactRequestSubmitter,
  type ClinicDetailData,
  type ClinicDetailOpeningHours,
  type ClinicDetailReviewReference,
  type PatientInquiryCreationContext,
} from '@/features/clinicDetail/contracts'
import { clinicDetailFixture, kordonClinicStoryLocation } from '@/stories/fixtures/clinicDetail'
import { ClinicLocationMapFixture } from '@/stories/fixtures/clinicLocationMap'
import { storyClinicProfileDoctorPortraits, storyClinicProfileGallery } from '@/stories/fixtures/assets'
import { withViewportStory } from '@/stories/utils/viewportMatrix'
import { Header } from '@/components/templates/Header/Component'
import { Footer } from '@/components/templates/Footer/Component'
import { PublicAccountMenu } from '@/components/templates/Header/PublicAccountMenu'
import { headerData, footerData } from '@/stories/fixtures/siteNavigation'
import { normalizeHeaderNavItems, normalizeFooterNavGroups } from '@/utilities/normalizeNavItems'
import { ClinicProfileAdapter } from '@/features/clinicDetail/ClinicProfileAdapter'
import { ClinicReviewSubmissionForm } from '@/components/organisms/ClinicDetail/ClinicReviewSubmissionForm'
import { getClinicProfileCopy, getClinicReviewsCopy } from '@/stories/fixtures/clinicProfileCopy'

type Scenario = 'guest' | 'signed-in' | 'expired-session' | 'error' | 'pending'
type Ports = 'default' | 'copy-fails' | 'save-fails' | 'map-allowed'
const fallbackPortrait = { src: '/images/placeholders/doctor-neutral-placeholder.webp', alt: '' }
const clinicName = 'Kordon Care Clinic'
const clinicSlug = 'kordon-care-clinic'
const contactHref = `/contact?clinic=${clinicSlug}&source=clinic-detail`
const privacyPolicyUrl = 'https://findmydoc.eu/privacy-policy'
const closed = { isClosed: true } as const
const profileCopy = getClinicProfileCopy('en')
const reviewFormCopy = getClinicReviewsCopy('en').form
const morning = { isClosed: false, opensAt: '09:00', closesAt: '13:00' } as const
const regularDay = { isClosed: false, opensAt: '09:00', closesAt: '17:00' } as const
const minimumOpeningHours: ClinicDetailOpeningHours = {
  monday: morning,
  tuesday: closed,
  wednesday: closed,
  thursday: closed,
  friday: closed,
  saturday: closed,
  sunday: closed,
}
const reviewReferences: Record<
  string,
  { doctor?: ClinicDetailReviewReference; treatment?: ClinicDetailReviewReference }
> = {
  'review-1': { doctor: { id: 'doctor-2' }, treatment: { id: 'treatment-1' } },
  'review-2': {
    doctor: { id: 'former-doctor', publicName: 'Dr. Leyla Yilmaz' },
    treatment: { id: 'treatment-4' },
  },
  'review-3': { doctor: { id: 'unpublished-doctor' }, treatment: { id: 'treatment-2' } },
  'review-4': { doctor: { id: 'doctor-1' }, treatment: { id: 'treatment-6' } },
  'review-5': {
    doctor: { id: 'doctor-8' },
    treatment: { id: 'former-treatment', publicName: 'Early feeding consultation' },
  },
}
const storyData: ClinicDetailData = {
  ...clinicDetailFixture,
  clinicName,
  clinicSlug,
  contactHref,
  galleryImages: storyClinicProfileGallery,
  breadcrumbs: [...clinicDetailFixture.breadcrumbs.slice(0, -1), { label: clinicName, href: `/clinics/${clinicSlug}` }],
  description:
    'A fictional multidisciplinary pediatric clinic in İzmir with clinic-provided treatment information and family-centered care details.',
  location: kordonClinicStoryLocation,
  openingHours: {
    ...minimumOpeningHours,
    tuesday: regularDay,
    wednesday: regularDay,
    thursday: regularDay,
    friday: morning,
  },
  doctors: clinicDetailFixture.doctors.slice(0, 12).map((doctor, index) => ({
    ...doctor,
    contactHref,
    image: storyClinicProfileDoctorPortraits[index]
      ? { src: storyClinicProfileDoctorPortraits[index], alt: '' }
      : fallbackPortrait,
  })),
  reviews: {
    ...clinicDetailFixture.reviews,
    items: clinicDetailFixture.reviews.items.map((review) =>
      review.kind === 'text'
        ? {
            ...review,
            ...reviewReferences[review.id],
            response: review.response ? { ...review.response, clinicName } : undefined,
          }
        : review,
    ),
  },
  trust: { ...clinicDetailFixture.trust, reviewCount: clinicDetailFixture.reviews.totalCount },
}
const guest: PatientInquiryCreationContext = { kind: 'guest' }
const signedIn: PatientInquiryCreationContext = {
  kind: 'authenticated',
  account: {
    id: '17',
    firstName: 'Alex',
    lastName: 'Patient',
    email: 'alex@example.test',
    phoneNumber: '+49 12345678',
  },
  loginHref: '#',
}
function StoryPage({
  data,
  scenario,
  ports,
  observeSubmit,
  observeSignIn,
  showReviewSubmission,
}: {
  data: ClinicDetailData
  scenario: Scenario
  ports: Ports
  observeSubmit?: (...args: Parameters<ClinicContactRequestSubmitter>) => void
  observeSignIn?: () => void
  showReviewSubmission?: boolean
}) {
  const [saved, setSaved] = React.useState(false)
  const [saveError, setSaveError] = React.useState('')
  const attempts = React.useRef(0)
  const isPatient = scenario !== 'guest'
  const submit = React.useCallback<ClinicContactRequestSubmitter>(
    async (...request) => {
      observeSubmit?.(...request)
      attempts.current += 1
      if (scenario === 'pending') return new Promise<{ id: string }>(() => {})
      if (scenario === 'expired-session' && attempts.current === 1)
        throw new ClinicContactRequestError('sessionExpired')
      if (scenario === 'error' && attempts.current === 1) throw new ClinicContactRequestError('failed')
      return scenario === 'guest'
        ? { id: 'storybook', preparation: { reference: 'storybook', expiresAt: '2027-01-08T12:00:00Z' } }
        : { id: 'storybook' }
    },
    [scenario, observeSubmit],
  )
  return (
    <div
      className="bg-site-canvas"
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
      }}
    >
      <Header
        navItems={normalizeHeaderNavItems(headerData)}
        rightActions={
          <PublicAccountMenu state={isPatient ? { kind: 'patient', displayName: 'Alex Patient' } : { kind: 'guest' }} />
        }
      />
      <ClinicProfileAdapter
        data={data}
        copy={profileCopy}
        inquiryCreation={scenario === 'guest' ? guest : signedIn}
        onSubmitContactRequest={submit}
        favorite={{
          isPatient,
          saved,
          error: saveError,
          onToggle: () => {
            if (ports === 'save-fails') setSaveError('Saving failed. Please try again.')
            else setSaved((value) => !value)
          },
          onSignIn: () => observeSignIn?.(),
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
        map={ports === 'map-allowed' ? { allowed: true, Component: ClinicLocationMapFixture } : { allowed: false }}
        privacyPolicyHref={privacyPolicyUrl}
        reviewSubmission={
          showReviewSubmission ? (
            <ClinicReviewSubmissionForm
              copy={reviewFormCopy}
              doctors={data.doctors}
              treatments={data.treatments}
              loginHref="#"
              onSubmit={async () => 'pending'}
            />
          ) : undefined
        }
      />
      <Footer footerGroups={normalizeFooterNavGroups(footerData)} />
    </div>
  )
}
const meta = {
  title: 'Domain/Clinic/Templates/ClinicProfileComplete',
  id: 'domain-clinic-organisms-clinicprofilecomplete',
  component: StoryPage,
  render: (args) => <StoryPage key={args.scenario} {...args} />,
  args: { data: storyData, scenario: 'guest', ports: 'default', showReviewSubmission: false },
  argTypes: {
    scenario: {
      control: 'select',
      options: ['guest', 'signed-in', 'expired-session', 'error', 'pending'],
    },
    ports: { control: 'select', options: ['default', 'copy-fails', 'save-fails', 'map-allowed'] },
  },
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs', 'domain:clinic', 'layer:template', 'status:stable', 'used-in:route:/clinics/[slug]'],
} satisfies Meta<typeof StoryPage>
export default meta
type Story = StoryObj<typeof meta>

async function choose(canvas: ReturnType<typeof within>, label: string, name: string, query = name) {
  const trigger = canvas.getByRole('combobox', { name: label })
  await userEvent.click(trigger)
  const popup = within(document.body)
  const search = popup.getByRole('combobox', { name: `Search ${label.toLowerCase()} options` })
  await expect(search).toHaveFocus()
  await userEvent.type(search, query)
  await userEvent.click(popup.getAllByRole('option', { name })[0]!)
  await expect(trigger).toHaveFocus()
}

export const Full: Story = { args: { ports: 'map-allowed' } }

const estimatedTreatment = {
  id: 'assessment',
  doctorIds: [storyData.doctors[0]!.id],
  name: 'Comprehensive diagnostic assessment',
  category: 'Diagnostics',
  priceFrom: 1200,
}
const zeroPriceTreatment = {
  id: 'brief-consultation',
  doctorIds: [storyData.doctors[0]!.id],
  name: 'Introductory consultation',
  priceFrom: 0,
}
function matchesEuroAmount(value: number) {
  const amount = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(value)
  return (text: string) => text.split(/\s+/).includes(amount)
}

const unpricedTreatment = { id: 'follow-up', doctorIds: [storyData.doctors[0]!.id], name: 'Follow-up assessment' }
const minimumDoctor = storyData.doctors[0]!
const minimumPhoto = storyData.galleryImages[0]!
const minimumProfile: ClinicDetailData = {
  ...storyData,
  heroImage: { src: minimumPhoto.src, alt: minimumPhoto.alt },
  galleryImages: [minimumPhoto],
  description: '',
  doctors: [
    {
      id: minimumDoctor.id,
      name: minimumDoctor.name,
      specialty: minimumDoctor.specialty,
      image: minimumDoctor.image,
      contactHref: minimumDoctor.contactHref,
    },
  ],
  treatments: [estimatedTreatment],
  location: {
    fullAddress: 'Kordon Klinik Sokak 12, Alsancak, 35220 İzmir, Türkiye',
    city: kordonClinicStoryLocation.city,
  },
  openingHours: minimumOpeningHours,
  reviews: { totalCount: 0, items: [] },
  trust: { ratingValue: null, reviewCount: 0, verification: 'unverified', accreditations: [], languages: ['English'] },
}

export const MinimumProfile: Story = {
  args: { data: minimumProfile },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: /^Opening hours/ })
    await userEvent.click(trigger)
    const dialog = await within(document.body).findByRole('dialog', { name: 'Opening hours' })
    const definitions = within(dialog).getAllByRole('definition')
    await expect(definitions).toHaveLength(7)
    await expect(Array.from(definitions[0]!.querySelectorAll('time'), (time) => time.dateTime)).toEqual([
      morning.opensAt,
      morning.closesAt,
    ])
    for (const day of definitions.slice(1)) {
      await expect(day.querySelector('time')).not.toBeInTheDocument()
      await expect(day).toHaveTextContent(/\S/)
    }
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const TreatmentEstimates: Story = {
  args: {
    data: { ...minimumProfile, treatments: [estimatedTreatment, zeroPriceTreatment, unpricedTreatment] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const group = { name: 'Estimated treatment price' }
    const overview = within(canvas.getByRole('tabpanel', { name: 'Overview' }))
    await expect(overview.queryByRole('group', group)).not.toBeInTheDocument()
    await userEvent.click(overview.getByRole('button', { name: /Comprehensive diagnostic assessment/ }))
    const dialog = within(await within(document.body).findByRole('dialog', { name: estimatedTreatment.name }))
    const detailEstimate = dialog.getByRole('group', group)
    await expect(within(detailEstimate).getByText(matchesEuroAmount(estimatedTreatment.priceFrom))).toBeVisible()
    const detailNote = detailEstimate.querySelector('p')!
    await expect(detailNote).toBeVisible()
    await expect(detailNote).toHaveTextContent(/\S/)
    const detailInquiry = dialog.getByRole('button', { name: 'Choose treatment & inquire' })
    await expect(detailEstimate.compareDocumentPosition(detailInquiry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(detailInquiry)
    const form = within(canvas.getByRole('form', { name: 'Clinic appointment request' }))
    const formEstimate = await form.findByRole('group', group)
    await expect(within(formEstimate).getByText(matchesEuroAmount(estimatedTreatment.priceFrom))).toBeVisible()
    const formNote = formEstimate.querySelector('p')!
    await expect(formNote).toBeVisible()
    await expect(formNote.textContent).toBe(detailNote.textContent)
    await expect(form.getAllByRole('group', group)).toHaveLength(1)

    await choose(form, 'Treatment', zeroPriceTreatment.name)
    await expect(
      within(form.getByRole('group', group)).getByText(matchesEuroAmount(zeroPriceTreatment.priceFrom)),
    ).toBeVisible()
    await choose(form, 'Treatment', unpricedTreatment.name)
    await expect(form.getByRole('combobox', { name: 'Treatment' })).toHaveTextContent(unpricedTreatment.name)
    await expect(form.queryByRole('group', group)).not.toBeInTheDocument()

    await choose(form, 'Treatment', estimatedTreatment.name)
    await choose(form, 'Doctor', minimumDoctor.name)
    await userEvent.click(form.getByRole('button', { name: 'Clear treatment' }))
    await expect(form.getByRole('combobox', { name: 'Doctor' })).toHaveTextContent(minimumDoctor.name)
    await expect(form.queryByRole('group', group)).not.toBeInTheDocument()
    await userEvent.click(form.getByRole('button', { name: 'Clear doctor' }))
  },
}

export const DoctorPortraitFallback: Story = {
  args: {
    data: {
      ...storyData,
      doctors: [{ ...storyData.doctors[0]!, image: fallbackPortrait }, ...storyData.doctors.slice(1)],
    },
  },
}

export const SaveFromInquiryCard = withViewportStory<Story>(
  {
    args: { scenario: 'signed-in' },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement)
      const card = canvas.getByRole('complementary', { name: 'Plan your inquiry' })
      const asideSave = within(card).getByRole('button', { name: 'Save clinic for later' })
      await userEvent.click(asideSave)
      await expect(asideSave).toHaveFocus()
      const headerSave = canvas.getAllByRole('button', { pressed: true }).find((button) => button !== asideSave)!
      await expect(headerSave).toBeVisible()
      await expect(headerSave).toHaveAccessibleName(/\S/)
      await userEvent.click(headerSave)
      await expect(asideSave).toHaveAttribute('aria-pressed', 'false')
    },
  },
  'public1280',
  'Save from inquiry card',
)

export const GuestSave: Story = {
  args: { observeSignIn: fn() },
  play: async ({ args, canvasElement }) => {
    const save = within(canvasElement).getByRole('button', { name: 'Save' })
    const initialName = save.textContent!.trim()
    await userEvent.click(save)
    await expect(args.observeSignIn).toHaveBeenCalledTimes(1)
    await expect(save).not.toHaveAttribute('aria-pressed')
    await expect(save.textContent!.trim()).toBe(initialName)
    await expect(save).toHaveAccessibleName(/\S/)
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
          priceFrom: 1200.5,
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

export const ChangeTreatment: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const doctor = args.data.doctors[0]!
    const treatment = args.data.treatments[3]!
    await choose(canvas, 'Doctor', doctor.name)
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    const directory = within(await canvas.findByRole('tabpanel', { name: /treatments/i }))
    const toggle = directory.getByRole('button', { name: 'View all treatments' })
    toggle.focus()
    await userEvent.keyboard('{Enter}')
    await expect(toggle).toHaveFocus()
    await userEvent.click(directory.getByRole('button', { name: `Select treatment: ${treatment.name}` }))
    const preference = canvas.getByRole('combobox', { name: 'Doctor' })
    await expect(preference).not.toHaveTextContent(doctor.name)
    await expect(preference).toHaveAccessibleDescription(expect.stringContaining(doctor.name))
    const summary = canvas.queryByRole('complementary', { name: 'Plan your inquiry' })
    await userEvent.click(preference)
    const popup = within(
      await within(document.body).findByRole('dialog', { name: profileCopy.inquiry.searchDoctorOptions }),
    )
    await userEvent.click(popup.getByRole('button', { name: profileCopy.doctors.viewAll }))
    await userEvent.type(popup.getByRole('combobox'), doctor.name)
    await expect(popup.getByRole('status')).toHaveTextContent(profileCopy.directory.incompatibleDoctor)
    await userEvent.keyboard('{Escape}')
    await expect(preference).toHaveAccessibleDescription(expect.stringContaining(doctor.name))
    if (summary) {
      await expect(
        within(summary).getByText((text) => text.includes(doctor.name) && text.includes(treatment.name)),
      ).toBeVisible()
    }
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
    const announcement = await canvas.findByText(
      (text, element) => element?.getAttribute('role') === 'status' && text.includes(treatment.name),
    )
    const summary = canvas.queryByRole('complementary', { name: 'Plan your inquiry' })
    if (summary) await expect(within(summary).getByText(matchesEuroAmount(treatment.priceFrom!))).toBeVisible()
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    await expect(
      await canvas.findByRole('button', { name: (name) => name.includes(treatment.name), pressed: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(canvas.getByRole('tab', { name: /doctors/i }))
    const doctor = args.data.doctors[0]!
    const profile = await canvas.findByRole('button', { name: `View profile for ${doctor.name}` })
    await userEvent.click(profile)
    const dialog = within(await within(document.body).findByRole('dialog', { name: doctor.name }))
    const selectDoctorAction = { name: 'Choose for inquiry' }
    const selectDoctor = dialog.getByRole('button', selectDoctorAction)
    const detailParagraphCount = dialog.getAllByRole('paragraph').length
    let exposedWhenAnnounced = false
    const observer = new MutationObserver(() => {
      if (!announcement.textContent?.includes(doctor.name)) return
      exposedWhenAnnounced = !announcement.closest('[aria-hidden="true"], [inert]')
      observer.disconnect()
    })
    observer.observe(announcement, { childList: true, characterData: true, subtree: true })
    try {
      await userEvent.click(selectDoctor)
      await expect(profile).toHaveFocus()
      await expect(announcement).toHaveTextContent(doctor.name)
      await expect(exposedWhenAnnounced).toBe(true)
    } finally {
      observer.disconnect()
    }
    await userEvent.click(profile)
    const openedAgain = within(await within(document.body).findByRole('dialog', { name: doctor.name }))
    const detailParagraphs = openedAgain.getAllByRole('paragraph')
    await expect(detailParagraphs).toHaveLength(detailParagraphCount + 1)
    await expect(openedAgain.queryByRole('button', selectDoctorAction)).not.toBeInTheDocument()
    await expect(detailParagraphs.at(-1)).toBeVisible()
    await expect(detailParagraphs.at(-1)).toHaveTextContent(/\S/)
    await userEvent.keyboard('{Escape}')
    await expect(profile).toHaveFocus()
    await expect(
      canvas.getByRole('button', { name: (name) => name.includes(doctor.name), pressed: true }),
    ).toBeVisible()
    if (summary) {
      const choices = within(summary)
      await userEvent.click(choices.getByRole('button', { name: 'Remove treatment selection' }))
      await expect(choices.getByRole('button', { name: 'Choose a treatment' })).toHaveFocus()
      await expect(choices.getByText(doctor.name)).toBeVisible()
      await expect(choices.queryByText(matchesEuroAmount(treatment.priceFrom!))).not.toBeInTheDocument()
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
      openingHours: undefined,
      reviews: { totalCount: 0, items: [] },
      trust: { ...storyData.trust, reviewCount: 0, ratingValue: null },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('form', { name: 'Clinic appointment request' })).not.toBeInTheDocument()
    await expect(canvas.queryByRole('button', { name: 'Make an inquiry' })).not.toBeInTheDocument()
    await expect(canvas.queryByRole('button', { name: /^Opening hours/ })).not.toBeInTheDocument()
    const doctors = canvas.getByRole('tab', { name: 'Doctors' })
    await userEvent.click(doctors)
    const directory = await canvas.findByRole('tabpanel', { name: 'Doctors' })
    await expect(doctors).toHaveAttribute('aria-selected', 'true')
    await expect(within(directory).queryByRole('searchbox')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('tab', { name: 'Overview' }))
  },
}
export const MapKeyboard: Story = {
  args: { ports: 'map-allowed' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: /^View location$/ })
    await userEvent.click(trigger)
    const dialog = within(await within(document.body).findByRole('dialog'))
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveFocus()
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
export const SaveFailure: Story = { args: { scenario: 'signed-in', ports: 'save-fails' } }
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
    await waitFor(() => {
      const paragraphs = within(status).getAllByRole('paragraph')
      expect(paragraphs).toHaveLength(2)
      expect(paragraphs[1]).toBeVisible()
      expect(paragraphs[1]).toHaveTextContent(/\S/)
    })
    await userEvent.click(dialog.getByRole('button', { name: 'Next photo' }))
    await expect(await dialog.findByRole('img', { name: args.data.galleryImages[1]!.alt })).toBeVisible()
    await expect(within(status).getAllByRole('paragraph')).toHaveLength(1)
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}
export const SignedIn: Story = { args: { scenario: 'signed-in' } }
export const Retry: Story = { args: { scenario: 'error' } }
export const Pending: Story = { args: { scenario: 'pending' } }

async function findInquiryFeedbackLink(canvas: ReturnType<typeof within>, role: 'alert' | 'status') {
  return waitFor(() => {
    const feedback = canvas.getAllByRole(role).find((region: HTMLElement) => within(region).queryByRole('link'))
    if (!feedback) throw new Error('Missing inquiry feedback link')
    return within(feedback).getByRole('link')
  })
}

async function prepareSignedInInquiry(
  canvas: ReturnType<typeof within>,
  doctorName: string,
  note = 'Please contact me about the options.',
) {
  await choose(canvas, 'Doctor', doctorName)
  await userEvent.type(canvas.getByRole('textbox', { name: 'Message' }), note)
  await userEvent.click(canvas.getByRole('checkbox'))
  return canvas.getByRole('button', { name: 'Send inquiry' })
}

export const PendingSubmission: Story = {
  args: { scenario: 'pending', observeSubmit: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    const submit = await prepareSignedInInquiry(canvas, args.data.doctors[0]!.name)
    await userEvent.click(submit)
    await expect(canvas.getByRole('form', { name: 'Clinic appointment request', busy: true })).toBeVisible()
    await expect(submit).toBeDisabled()
    await expect(args.observeSubmit).toHaveBeenCalledTimes(1)
  },
}

const observeExpiredSessionSubmit = fn<NonNullable<React.ComponentProps<typeof StoryPage>['observeSubmit']>>()

export const ExpiredSession: Story = {
  args: { scenario: 'expired-session', observeSubmit: observeExpiredSessionSubmit },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    const doctorName = args.data.doctors[0]!.name
    const note = 'Synthetic inquiry kept after the session ends.'
    const submit = await prepareSignedInInquiry(canvas, doctorName, note)
    await userEvent.click(submit)
    const login = await findInquiryFeedbackLink(canvas, 'alert')
    await expect(login).toHaveAttribute('href', signedIn.loginHref)
    await expect(login).toHaveAttribute('target', '_blank')
    await waitFor(() => expect(login.closest('[role="alert"]')).toHaveFocus())
    await expect(canvas.getByRole('textbox', { name: 'Message' })).toHaveValue(note)
    await expect(canvas.getByRole('combobox', { name: 'Doctor' })).toHaveTextContent(doctorName)
    await userEvent.click(submit)
    await expect(await findInquiryFeedbackLink(canvas, 'status')).toHaveAttribute(
      'href',
      '/en/patient/inquiries/storybook',
    )
    await expect(observeExpiredSessionSubmit).toHaveBeenCalledTimes(2)
    await expect(observeExpiredSessionSubmit.mock.calls[1]).toEqual(observeExpiredSessionSubmit.mock.calls[0])
  },
}

export const GuestInquiry: Story = {
  args: { observeSubmit: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const message = canvas.getByRole('textbox', { name: 'Message' })
    const messageText = 'Please contact me about the options.'
    await userEvent.type(message, messageText)
    const descriptions = message.getAttribute('aria-describedby')!.split(/\s+/)
    const describedNumbers = descriptions.flatMap((id) => {
      const description = message.ownerDocument.getElementById(id)?.textContent ?? ''
      return (description.match(/\d[\d,]*/g) ?? []).map((number) => Number(number.replaceAll(',', '')))
    })
    await expect(describedNumbers).toEqual([messageText.length, 3000])
    await userEvent.type(canvas.getByRole('textbox', { name: 'First Name' }), 'Alex')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Last Name' }), 'Patient')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Phone Number' }), '+49 12345678')
    await userEvent.type(canvas.getByRole('textbox', { name: 'Email' }), 'alex@example.test')
    const consent = canvas.getByRole('checkbox')
    const submit = canvas.getByRole('button', { name: 'Continue with inquiry' })
    await userEvent.click(submit)
    await expect(consent).toHaveAttribute('aria-invalid', 'true')
    await userEvent.click(consent)
    await userEvent.click(submit)
    const treatmentPicker = canvas.getByRole('combobox', { name: 'Treatment' })
    await expect(treatmentPicker).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(treatmentPicker).toHaveFocus())
    await expect(args.observeSubmit).not.toHaveBeenCalled()
    const treatment = args.data.treatments[0]!
    await choose(canvas, 'Treatment', treatment.name)
    await userEvent.click(submit)
    await waitFor(() => expect(submit).toBeDisabled())
    await expect(args.observeSubmit).toHaveBeenCalledTimes(1)
    await expect(args.observeSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: String(args.data.clinicId),
        treatmentId: treatment.id,
        consent: true,
        accountAuthorization: true,
        journeyLocale: 'en',
        message: messageText,
      }),
      false,
    )
    const registration = await findInquiryFeedbackLink(canvas, 'status')
    await expect(registration).toHaveAttribute('href', '/en/register/patient?inquiry=storybook')
  },
}
export const SignedInRetry: Story = {
  args: { scenario: 'error', observeSubmit: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const doctor = args.data.doctors[0]!
    const treatment = args.data.treatments[0]!
    const submit = await prepareSignedInInquiry(canvas, doctor.name)
    await choose(canvas, 'Treatment', treatment.name)
    await userEvent.click(submit)
    await expect(await canvas.findByRole('alert')).toBeVisible()
    await userEvent.click(submit)
    await waitFor(() => expect(submit).toBeDisabled())
    const inquiry = await findInquiryFeedbackLink(canvas, 'status')
    await expect(inquiry).toBeVisible()
    await expect(inquiry).toHaveAttribute('href', '/en/patient/inquiries/storybook')

    for (const [tabName, selectedName] of [
      [/^Doctors/, doctor.name],
      [/^Treatments/, treatment.name],
    ] as const) {
      await userEvent.click(canvas.getByRole('tab', { name: tabName }))
      const directory = within(await canvas.findByRole('tabpanel', { name: tabName }))
      await userEvent.click(
        directory.getByRole('button', { name: (name) => name.includes(selectedName), pressed: true }),
      )
      await expect(inquiry).toBeVisible()
      await expect(submit).toBeDisabled()
    }
    await expect(args.observeSubmit).toHaveBeenCalledTimes(2)
  },
}

export const InquiryPrivacy: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Privacy information' })
    const checkbox = canvas.getByRole('checkbox')
    const message = canvas.getByRole('textbox', { name: 'Message' })
    const draft = 'A draft to keep while reading the privacy information.'
    await userEvent.type(message, draft)
    await userEvent.click(trigger)
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Privacy information' }))
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveFocus()
    const policyLink = dialog.getByRole('link', { name: /open privacy policy/i })
    await expect(policyLink).toHaveAttribute('href', privacyPolicyUrl)
    await expect(policyLink).toHaveAttribute('target', '_blank')
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
    await expect(message).toHaveValue(draft)
    await expect(checkbox).not.toBeChecked()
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
    await userEvent.type(search, 'x')
    await userEvent.click(within(document.body).getByRole('button', { name: 'Clear search' }))
    await expect(search).toHaveValue('')
    await expect(search).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()

    for (const [label, choices, initialPrefix, filteredPrefix] of [
      ['Treatment', args.data.treatments, 'Fami', 'Rout'],
      [
        'Doctor',
        args.data.doctors.filter((doctor) => args.data.treatments.at(-1)?.doctorIds?.includes(doctor.id)),
        'Dr. L',
        'Dr. N',
      ],
    ] as const) {
      const name = choices.at(-1)!.name
      await choose(canvas, label, name, initialPrefix)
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
        expect(filteredPopup.getByRole('status')).not.toBeEmptyDOMElement()
        expect(filteredSearch).not.toHaveAttribute('aria-activedescendant')
      })
      await userEvent.clear(filteredSearch)
      await userEvent.type(filteredSearch, filteredPrefix)
      const filteredChoice = await filteredPopup.findByRole('option', { name: choices[0]!.name, selected: true })
      await expect(filteredPopup.getAllByRole('option')).toHaveLength(1)
      await expect(filteredSearch).toHaveAttribute('aria-activedescendant', filteredChoice.id)
      filteredPopup.getByRole('button', { name: 'Clear search' }).focus()
      await userEvent.keyboard('{Enter}')
      await expect(filteredSearch).toHaveFocus()
      await expect(filteredSearch).toHaveValue('')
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
    const overview = within(canvas.getByRole('tabpanel', { name: 'Overview' }))
    await expect(overview.getByText(review.comment)).toBeVisible()
    const readReviews = overview.getByRole('button', {
      name: new RegExp(`^${args.data.reviews.totalCount} patient reviews?$`),
    })
    await userEvent.click(readReviews)
    const reviews = await within(document.body).findByRole('dialog', { name: 'Patient experiences' })
    await waitFor(() => expect(reviews).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await expect(readReviews).toHaveFocus()
    await expect(canvas.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    const information = canvas.getByRole('button', { name: 'All clinic information' })
    await userEvent.click(information)
    const details = within(document.body).getByRole('dialog')
    await waitFor(() => expect(details).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await expect(information).toHaveFocus()
  },
}

export const ReviewSubmissionPlacement: Story = {
  args: { showReviewSubmission: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const readReviews = canvas.getByRole('button', { name: 'Read reviews' })
    const writeReview = { name: reviewFormCopy.heading }

    await userEvent.click(readReviews)
    const panel = within(await within(canvasElement.ownerDocument.body).findByRole('dialog'))
    await expect(panel.getByRole('searchbox', { name: 'Search reviews' })).toBeVisible()
    await expect(panel.queryByRole('button', writeReview)).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect(readReviews).toHaveFocus()

    await userEvent.click(canvas.getByRole('tab', { name: /^Reviews/ }))
    const reviews = within(await canvas.findByRole('tabpanel', { name: /^Reviews/ }))
    await userEvent.click(reviews.getByRole('button', writeReview))
    await expect(reviews.getByRole('form', writeReview)).toBeVisible()
  },
}

export const CrosslinksNavigation: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    const overview = within(canvas.getByRole('tabpanel', { name: 'Overview' }))
    const firstTreatment = args.data.treatments[0]!
    const otherTreatment = args.data.treatments[1]!
    const pediatrician = args.data.doctors[1]!
    const secondDoctor = args.data.doctors[8]!
    const previousSelection = args.data.treatments[2]!

    await choose(canvas, 'Treatment', previousSelection.name)
    const review = args.data.reviews.items[0]!
    if (review.kind !== 'text') throw new Error('Expected a text review')
    const reviewArticle = within(overview.getByText(review.comment).closest('article')!)
    const treatmentFromReview = reviewArticle.getByRole('button', { name: firstTreatment.name })
    treatmentFromReview.focus()
    await userEvent.keyboard('{Enter}')

    const treatment = within(await body.findByRole('dialog', { name: firstTreatment.name }))
    const doctorFromTreatment = treatment.getByRole('button', { name: new RegExp(pediatrician.name) })
    await expect(treatment.getByRole('button', { name: new RegExp(secondDoctor.name) })).toBeVisible()
    await userEvent.click(doctorFromTreatment)

    const doctor = within(await body.findByRole('dialog', { name: pediatrician.name }))
    const treatmentFromDoctor = doctor.getByRole('button', { name: new RegExp(otherTreatment.name) })
    await userEvent.click(treatmentFromDoctor)
    const relatedTreatment = within(await body.findByRole('dialog', { name: otherTreatment.name }))
    await userEvent.click(relatedTreatment.getByRole('button', { name: 'Back' }))
    await expect(treatmentFromDoctor).toHaveFocus()

    await userEvent.click(doctor.getByRole('button', { name: 'Back' }))
    await expect(doctorFromTreatment).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(treatmentFromReview).toHaveFocus()

    const formerDoctor = reviewReferences['review-2']!.doctor!.publicName!
    const reviewWithFormerDoctor = within(
      overview.getAllByRole('article').find((article) => article.textContent?.includes(formerDoctor))!,
    )
    await expect(reviewWithFormerDoctor.getByText(formerDoctor, { exact: true })).toBeVisible()
    await expect(reviewWithFormerDoctor.queryByRole('button', { name: formerDoctor })).not.toBeInTheDocument()
    await expect(reviewWithFormerDoctor.getByRole('button', { name: args.data.treatments[3]!.name })).toBeVisible()

    await userEvent.click(canvas.getByRole('tab', { name: /^Reviews/ }))
    const reviews = within(await canvas.findByRole('tabpanel', { name: /^Reviews/ }))
    const reviewWithMissingDoctor = within(
      reviews
        .getAllByRole('article')
        .find((article) => article.textContent?.includes(args.data.reviews.items[2]!.authorName!))!,
    )
    const remainingReferences = within(reviewWithMissingDoctor.getByRole('list', { name: 'Review context' }))
    await expect(remainingReferences.getAllByRole('listitem')).toHaveLength(1)
    await expect(remainingReferences.getByRole('button', { name: otherTreatment.name })).toBeVisible()

    const formerTreatment = reviewReferences['review-5']!.treatment!.publicName!
    await expect(reviews.getByText(formerTreatment, { exact: true })).toBeVisible()
    await expect(reviews.queryByRole('button', { name: formerTreatment })).not.toBeInTheDocument()

    const search = reviews.getByRole('searchbox', { name: 'Search reviews' })
    const query = args.data.reviews.items[0]!.authorName!
    const filters = reviews.queryByRole('button', { name: /^Filters/ })
    if (filters) await userEvent.click(filters)
    const rating = reviews.getByRole('combobox', { name: /rating/i })
    await userEvent.selectOptions(rating, '5')
    await userEvent.type(search, query)
    const doctorFromReview = await reviews.findByRole('button', { name: pediatrician.name })
    await userEvent.click(doctorFromReview)
    await body.findByRole('dialog', { name: pediatrician.name })
    await userEvent.keyboard('{Escape}')
    await expect(doctorFromReview).toHaveFocus()
    await expect(search).toHaveValue(query)
    await expect(rating).toHaveValue('5')

    await userEvent.click(canvas.getByRole('tab', { name: 'Overview' }))
    await expect(await canvas.findByRole('combobox', { name: 'Treatment' })).toHaveTextContent(previousSelection.name)
    await expect(canvas.queryByRole('button', { name: 'Clear doctor' })).not.toBeInTheDocument()
  },
}

export const LocationFromDirectory: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('tab', { name: /doctors/i }))
    await canvas.findByRole('tabpanel', { name: /doctors/i })
    await userEvent.click(canvas.getByRole('button', { name: /view location/i }))
    const heading = within(await canvas.findByRole('region', { name: 'Clinic Location' })).getByRole('heading')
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
    const trigger = canvas.getByRole('button', { name: `View all ${args.data.treatments.length} treatments` })
    const treatment = args.data.treatments[0]!
    const treatmentPreview = within(trigger.closest('section')!)
    await expect(treatmentPreview.getAllByRole('button')).toHaveLength(5)
    await expect(treatmentPreview.getByRole('button', { name: /Asthma Management Plan/ })).toBeVisible()
    await expect(treatmentPreview.queryByRole('button', { name: treatment.name })).not.toBeInTheDocument()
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
    await expect(
      panel.getByRole('link', { name: `Compare clinics for this treatment: ${treatment.name}` }),
    ).toHaveAttribute('href', treatment.comparisonLink?.href)
    await userEvent.click(panel.getByRole('button', { name: 'Choose treatment & inquire' }))
    const heading = canvas.getByRole('heading', { name: 'Contact the clinic' })
    await waitFor(() => expect(heading).toHaveFocus())
    await expect(heading.getBoundingClientRect().bottom).toBeLessThan(window.innerHeight)
    await expect(canvas.getByRole('combobox', { name: 'Treatment' })).toHaveTextContent(treatment.name)
  },
}
