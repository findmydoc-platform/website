import { InquiryCopyProvider } from '@/features/uiCopy/InquiryCopyProvider.client'
import { patientInquiryStoryMessages } from '@/stories/fixtures/patientInquiryCopy'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { InquiryPreparationNotices } from './Component'

async function expectReadableAction(link: HTMLElement) {
  const rgb = getComputedStyle(link).color.match(/\d+/g)!.slice(0, 3).map(Number)
  const luminance = (channels: number[]) =>
    channels
      .map((channel) => channel / 255)
      .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0)
  const foreground = luminance(rgb),
    background = luminance([248, 249, 250])
  await expect(
    (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
  ).toBeGreaterThanOrEqual(4.5)
}

const meta = {
  title: 'Domain/Inquiry/Organisms/InquiryPreparationNotices',
  component: InquiryPreparationNotices,
  decorators: [
    (Story, { args }) => (
      <InquiryCopyProvider locale={args.locale ?? 'en'} messages={patientInquiryStoryMessages[args.locale ?? 'en']}>
        <Story />
      </InquiryCopyProvider>
    ),
  ],
  tags: ['autodocs', 'domain:inquiry', 'layer:organism', 'status:stable', 'used-in:route:patient-inquiries'],
  args: {
    signInHref: '/en/login/patient?next=%2Fen%2Fpatient%2Finquiries',
    items: [
      {
        reference: 'synthetic-preparation',
        authorizedAt: '2026-11-07T12:00:00.000Z',
        expiresAt: '2026-11-14T12:00:00.000Z',
        status: 'try-again',
        clinicName: 'Synthetic clinic with a long destination name for small screens',
      },
    ],
    loading: [],
    onRetry: fn(),
  },
} satisfies Meta<typeof InquiryPreparationNotices>
export default meta
type Story = StoryObj<typeof meta>

export const Retry: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('alert')).not.toBeInTheDocument()
    await expectReadableAction(canvas.getByRole('button', { name: 'Try again' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }))
    await expect(args.onRetry).toHaveBeenCalledWith('synthetic-preparation')
  },
}
export const Sending: Story = { args: { loading: ['synthetic-preparation'] } }

export const PasswordSignInRequired: Story = {
  args: {
    items: [
      {
        reference: 'synthetic-password-proof',
        authorizedAt: '2026-11-07T12:00:00.000Z',
        expiresAt: '2026-11-14T12:00:00.000Z',
        status: 'sign-in-required',
        clinicName: 'Synthetic clinic',
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Sign in to send your inquiry' })).toHaveAttribute(
      'href',
      '/en/login/patient?next=%2Fen%2Fpatient%2Finquiries',
    )
    await expect(canvas.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    await expectReadableAction(canvas.getByRole('link'))
  },
}

export const IndependentFailures: Story = {
  args: {
    items: [
      {
        reference: 'clinic-b',
        authorizedAt: '2026-11-07T12:00:00.000Z',
        expiresAt: '2026-11-14T12:00:00.000Z',
        status: 'try-again',
        clinicName: 'Synthetic clinic B with a long destination name for narrow screens',
      },
      {
        reference: 'clinic-c',
        authorizedAt: '2026-11-08T12:00:00.000Z',
        expiresAt: '2026-11-15T12:00:00.000Z',
        status: 'try-again',
        clinicName: 'Synthetic clinic C',
      },
    ],
    errors: { 'clinic-b': 'Synthetic preparation failure 792.' },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const notices = canvas.getAllByRole('listitem')
    await expect(within(notices[0]!).getByRole('alert')).toHaveTextContent('Synthetic preparation failure 792.')
    await expect(within(notices[1]!).queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(within(notices[1]!).getByRole('button', { name: 'Try again' }))
    await expect(args.onRetry).toHaveBeenCalledWith('clinic-c')
  },
}

export const UnknownOutcome: Story = {
  args: {
    items: [
      {
        reference: 'synthetic-preparation',
        authorizedAt: '2026-11-07T12:00:00.000Z',
        expiresAt: '2026-11-14T12:00:00.000Z',
        status: 'outcome-unknown',
        clinicName: 'Synthetic clinic',
      },
    ],
    onCheckStatus: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    await expectReadableAction(canvas.getByRole('button', { name: 'Check status' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Check status' }))
    await expect(args.onCheckStatus).toHaveBeenCalledWith('synthetic-preparation')
  },
}
export const Submitted: Story = {
  args: {
    items: [
      {
        reference: 'synthetic-completed',
        authorizedAt: '2026-11-07T12:00:00.000Z',
        expiresAt: '2026-11-14T12:00:00.000Z',
        status: 'submitted',
        inquiryId: 'synthetic-inquiry',
        clinicName: 'Synthetic clinic',
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'View inquiry' })).toHaveAttribute(
      'href',
      '/en/patient/inquiries/synthetic-inquiry',
    )
    await expect(canvas.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    await expectReadableAction(canvas.getByRole('link'))
  },
}
