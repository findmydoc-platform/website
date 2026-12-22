import { ClinicProfileCopyContext } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { getClinicProfileCopy } from '@/stories/fixtures/clinicProfileCopy'
import * as React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { clinicDetailFixture } from '@/stories/fixtures/clinicDetail'
import { ClinicProfileExperience, type ClinicProfileExperienceProps } from './ClinicProfileExperience'

const realisticFixture = {
  ...clinicDetailFixture,
  doctors: clinicDetailFixture.doctors.map((doctor, index) =>
    index === 0
      ? doctor
      : { ...doctor, image: { src: '/images/placeholders/doctor-neutral-placeholder.webp', alt: '' } },
  ),
}

const meta = {
  title: 'Domain/Clinic/Organisms/ClinicProfileExperience',
  component: ClinicProfileExperience,
  args: {
    data: realisticFixture,
    favorite: { isPatient: true, saved: false, onToggle: () => {}, onSignIn: () => {} },
    share: { url: 'https://example.test/clinic', onCopy: async () => {} },
    map: { allowed: false },
    selectedDoctorId: null,
    selectedTreatmentId: null,
    onDoctorChange: () => {},
    onTreatmentChange: () => {},
  },
  render: (args) => <ControlledExperience {...args} />,
  decorators: [
    (Story) => (
      <ClinicProfileCopyContext.Provider value={getClinicProfileCopy('en')}>
        <Story />
      </ClinicProfileCopyContext.Provider>
    ),
    (Story) => (
      <div
        onClickCapture={(event) => {
          if ((event.target as HTMLElement).closest('a')) event.preventDefault()
        }}
      >
        <Story />
      </div>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs', 'domain:clinic', 'layer:organism', 'status:stable', 'used-in:route:/clinics/[slug]'],
} satisfies Meta<typeof ClinicProfileExperience>
export default meta
type Story = StoryObj<typeof meta>

function ControlledExperience(args: ClinicProfileExperienceProps) {
  const [doctor, setDoctor] = React.useState<string | null>(args.selectedDoctorId)
  const [treatment, setTreatment] = React.useState<string | null>(args.selectedTreatmentId)
  return (
    <ClinicProfileExperience
      {...args}
      selectedDoctorId={doctor}
      selectedTreatmentId={treatment}
      onDoctorChange={setDoctor}
      onTreatmentChange={setTreatment}
    />
  )
}

export const Discovery: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    const search = await canvas.findByRole('searchbox', { name: /search treatments/i })
    await userEvent.type(search, 'Genetic Counseling')
    await expect(canvas.getByRole('heading', { name: 'Genetic Counseling' })).toBeVisible()
    const select = canvas.getByRole('button', { name: /select treatment: Genetic Counseling/i })
    await userEvent.click(select)
    await expect(select).toHaveAttribute('aria-pressed', 'true')
    const detail = canvas.getByRole('button', { name: /treatment details for Genetic Counseling/i })
    await userEvent.click(detail)
    const dialog = await within(document.body).findByRole('dialog')
    await waitFor(() => expect(dialog).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await expect(detail).toHaveFocus()
  },
}

export const OverviewTreatments: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const overview = canvas.getByRole('tabpanel', { name: 'Overview' })
    const treatmentName = 'Asthma Management Plan'
    const treatment = within(overview).getByRole('button', {
      name: (name) => name.includes(treatmentName),
    })
    await expect(treatment).toBeVisible()
    await userEvent.click(treatment)
    await expect(await within(document.body).findByRole('dialog', { name: treatmentName })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(treatment).toHaveFocus()
  },
}

const detailedConsultation = {
  id: 'consultation',
  name: 'Joint assessment',
  category: 'Diagnostics',
  priceFrom: 123456.78,
  offerDetails: {
    summary: 'A two-day visit with the assessment team and a written plan for your local doctor.',
    includedServices: ['Consultation', 'Written report'],
    processSteps: ['Upload your records', 'Meet your specialist'],
    duration: 'Two visits over three days',
    careCoordination: 'Support in German and English',
    aftercare: 'A call with your coordinator one week later',
    exclusions: 'Transport and accommodation',
  },
}

export const ClinicOffer: Story = {
  args: { data: { ...realisticFixture, treatments: [detailedConsultation] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const card = canvas.getByRole('button', { name: /Joint assessment/ })
    await expect(within(card).getByText(detailedConsultation.offerDetails.summary)).toBeInTheDocument()
    await userEvent.click(card)
    const dialog = within(await within(document.body).findByRole('dialog', { name: detailedConsultation.name }))
    await expect(dialog.getByText(detailedConsultation.offerDetails.summary)).toBeVisible()
    await expect(dialog.getByText(detailedConsultation.offerDetails.aftercare)).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(card).toHaveFocus()
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    const directory = within(await canvas.findByRole('tabpanel', { name: /treatments/i }))
    await expect(directory.getByText(detailedConsultation.offerDetails.summary)).toBeVisible()
  },
}

export const Sparse: Story = {
  args: {
    data: { ...clinicDetailFixture, treatments: [], doctors: [], galleryImages: [], description: '', location: {} },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('tab', { name: 'Treatments' }))
    await expect(await canvas.findByRole('tabpanel', { name: 'Treatments' })).toBeVisible()
    await expect(canvas.queryByRole('searchbox')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('tab', { name: 'Doctors' }))
    await expect(await canvas.findByRole('tabpanel', { name: 'Doctors' })).toBeVisible()
    await expect(canvas.queryByRole('searchbox')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('tab', { name: /reviews/i }))
    await expect(await canvas.findByRole('tabpanel', { name: /reviews/i })).toBeVisible()
  },
}

const freeConsultation = {
  id: 'zero',
  doctorIds: ['generic'],
  name: 'Alpha consultation',
  category: 'Diagnostics',
  priceFrom: 0,
}
const discoveryData = {
  ...clinicDetailFixture,
  treatments: [freeConsultation, ...clinicDetailFixture.treatments],
  doctors: [
    {
      ...clinicDetailFixture.doctors[0]!,
      id: 'generic',
      name: 'Dr. Alex Example',
      specialty: 'General Practice',
      languages: ['Swedish'],
    },
    ...realisticFixture.doctors.slice(1),
  ],
}

export const FilteringAndSelection: Story = {
  args: { data: discoveryData },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    const treatments = within(await canvas.findByRole('tabpanel', { name: /treatments/i }))
    const amount = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(freeConsultation.priceFrom)
    const row = treatments.getByRole('heading', { name: freeConsultation.name }).closest('article')!
    await expect(within(row).getByRole('strong')).toBeVisible()
    await expect(within(row).getByRole('strong').textContent?.trim().split(/\s+/)).toContain(amount)
    await userEvent.click(canvas.getByRole('button', { name: /select treatment: Alpha consultation/i }))
    const pages = within(treatments.getByRole('navigation', { name: 'Treatment pages' }))
    const secondPage = pages.getByRole('button', { name: 'Page 2' })
    await userEvent.click(secondPage)
    await expect(secondPage).toHaveAttribute('aria-current', 'page')
    await waitFor(() => expect(treatments.getByRole('status')).toHaveFocus())
    await userEvent.click(pages.getByRole('button', { name: 'Previous page' }))
    await expect(
      canvas.getByRole('button', { name: (name) => name.includes(freeConsultation.name), pressed: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    const search = canvas.getByRole('searchbox', { name: /search treatments/i })
    await userEvent.type(search, 'no-such-treatment')
    await expect(canvas.queryByRole('button', { name: /treatment details for/i })).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('button', { name: /reset filters/i }))
    await expect(search).toHaveFocus()
    await expect(
      canvas.getByRole('button', { name: (name) => name.includes(freeConsultation.name), pressed: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(canvas.getByRole('tab', { name: /doctors/i }))
    const doctors = within(await canvas.findByRole('tabpanel', { name: /doctors/i }))
    const specialty = doctors.getByRole('combobox', { name: /filter by specialty/i })
    await expect(within(specialty).queryByRole('option', { name: 'General Practice' })).not.toBeInTheDocument()
    await userEvent.type(doctors.getByRole('searchbox', { name: /search name/i }), 'Swedish')
    await expect(canvas.getByRole('heading', { name: 'Dr. Alex Example' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /choose for inquiry: Dr. Alex Example/i }))
    const details = canvas.getByRole('button', { name: /view profile for Dr. Alex Example/i })
    await userEvent.click(details)
    const dialog = await within(document.body).findByRole('dialog')
    await expect(within(dialog).queryByText('General Practice')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect(details).toHaveFocus()
    await userEvent.click(canvas.getByRole('tab', { name: /treatments/i }))
    await expect(
      await canvas.findByRole('button', { name: (name) => name.includes(freeConsultation.name), pressed: true }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

export const VisitInformation: Story = {
  args: {
    data: {
      ...realisticFixture,
      facilities: [{ label: 'Access', value: 'Step-free entrance' }],
      arrival: [{ label: 'Transfer', value: 'Use entrance B' }],
      internationalCare: [{ label: 'Written plan', value: 'French' }],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const copy = getClinicProfileCopy('en')
    const body = within(document.body)
    await userEvent.click(canvas.getByRole('button', { name: copy.overview.explore }))
    const about = within(await body.findByRole('dialog'))
    await userEvent.click(about.getByRole('button', { name: copy.facilities.title }))
    await expect(await body.findByText('Step-free entrance')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    if (!body.queryByRole('dialog')) await userEvent.click(canvas.getByRole('button', { name: copy.overview.explore }))
    await userEvent.click(await body.findByRole('button', { name: copy.support.panelTitle }))
    await expect(await body.findByText('French')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    if (body.queryByRole('dialog')) await userEvent.keyboard('{Escape}')
    await userEvent.click(await canvas.findByRole('button', { name: copy.location.viewLocation }))
    await expect(await body.findByText('Use entrance B')).toBeVisible()
  },
}
