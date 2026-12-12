import { ClinicProfileCopyContext } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { getClinicProfileCopy } from '@/stories/fixtures/clinicProfileCopy'
import { ClinicLocationMapFixture } from '@/stories/fixtures/clinicLocationMap'
import * as React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { clinicDetailFixture, kordonClinicStoryLocation } from '@/stories/fixtures/clinicDetail'
import { withViewportStory } from '@/stories/utils/viewportMatrix'
import { ClinicProfile, type ClinicProfileProps } from './ClinicProfile'

const data = {
  ...clinicDetailFixture,
  galleryImages: clinicDetailFixture.galleryImages.slice(0, 5),
  trust: { ...clinicDetailFixture.trust, reviewCount: clinicDetailFixture.reviews.totalCount },
}
const meta = {
  title: 'Domain/Clinic/Organisms/ClinicProfile',
  component: ClinicProfile,
  args: {
    data,
    favorite: { isPatient: true, saved: false, onToggle: () => {}, onSignIn: () => {} },
    share: { url: 'https://example.test/clinic', onCopy: async () => {} },
    map: { allowed: false },
  },
  render: (args) => <ControlledProfile {...args} />,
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
} satisfies Meta<typeof ClinicProfile>
export default meta

type Story = StoryObj<typeof meta>
function ControlledProfile(args: ClinicProfileProps) {
  const [saved, setSaved] = React.useState(args.favorite.saved)
  return <ClinicProfile {...args} favorite={{ ...args.favorite, saved, onToggle: () => setSaved((value) => !value) }} />
}

export const Gallery: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: /view all photos/i })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    const dialog = await within(document.body).findByRole('dialog')
    await waitFor(() => expect(dialog).toBeVisible())
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next photo' }))
    const nextPhoto = await within(dialog).findByRole('img', { name: data.galleryImages[1]!.alt })
    await waitFor(() => expect(nextPhoto).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}
export const SaveAndShare: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const save = canvas.getByRole('button', { name: 'Save' })
    await userEvent.click(save)
    await expect(save).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(save)
    await expect(save).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(canvas.getByRole('button', { name: 'Share' }))
    const popup = within(await within(document.body).findByRole('dialog', { name: 'Share clinic' }))
    const copyLink = popup.getByRole('button', { name: 'Copy link' })
    const initialLabel = copyLink.textContent
    await userEvent.click(copyLink)
    await expect(copyLink).not.toHaveTextContent(initialLabel!.trim())
    await expect(copyLink).toHaveAccessibleName(/\S/)
    await expect(popup.getAllByRole('status').some((status) => status.textContent?.trim())).toBe(true)
  },
}

export const NativeShare: Story = {
  args: {
    share: {
      url: 'https://example.test/clinic',
      onCopy: async () => {},
      native: { isAvailable: () => true, onShare: fn(async () => {}) },
    },
  },
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Share' })
    await userEvent.click(trigger)
    const dialog = await within(document.body).findByRole('dialog', { name: 'Share clinic' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Share' }))
    await expect(args.share.native!.onShare).toHaveBeenCalledTimes(1)
    await expect(within(dialog).getByRole('button', { name: 'Copy link' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const GuestSave: Story = {
  args: { favorite: { isPatient: false, saved: false, onToggle: fn(), onSignIn: fn() } },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Save' }))
    await expect(args.favorite.onSignIn).toHaveBeenCalled()
    await expect(args.favorite.onToggle).not.toHaveBeenCalled()
  },
}
export const ShareFailure: Story = {
  args: {
    share: {
      url: 'https://example.test/clinic',
      onCopy: async () => {
        throw new Error('Unavailable')
      },
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Share' }))
    const popup = within(await within(document.body).findByRole('dialog', { name: 'Share clinic' }))
    await userEvent.click(popup.getByRole('button', { name: 'Copy link' }))
    await expect(popup.getByRole('textbox')).toHaveValue('https://example.test/clinic')
  },
}
export const NoPhotos: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button', { name: /view.*photo/i })).not.toBeInTheDocument()
  },
  args: {
    data: {
      ...data,
      galleryImages: [],
      location: {},
      description: '',
      trust: { ratingValue: null, reviewCount: 0, verification: 'unverified', languages: [], accreditations: [] },
    },
  },
}
export const OnePhoto: Story = { args: { data: { ...data, galleryImages: data.galleryImages.slice(0, 1) } } }
export const FailedPhoto: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const fallback = canvasElement.querySelector('[role="img"]')
      expect(fallback).toBeVisible()
      expect(fallback).toHaveAccessibleName(/\S/)
    })
  },
  args: {
    data: { ...data, galleryImages: [{ id: 'failed', src: 'data:image/png,unavailable', alt: 'Clinic photo' }] },
  },
}
const mapProfile = { ...data, clinicName: 'Kordon Care Clinic', location: kordonClinicStoryLocation }

export const MapAllowed: Story = {
  args: { data: mapProfile, map: { allowed: true, Component: ClinicLocationMapFixture } },
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'View location' })
    await userEvent.click(trigger)
    const dialog = await within(document.body).findByRole('dialog')
    await expect(
      within(dialog).getByRole('region', { name: `Interactive map of ${mapProfile.clinicName}` }),
    ).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}
export const MapDenied: Story = {
  args: { data: mapProfile, map: { allowed: false, Component: ClinicLocationMapFixture } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: new RegExp(mapProfile.location.fullAddress) }))
    const location = canvas.getByRole('region', { name: 'Clinic Location' })
    await expect(location).toHaveFocus()
    await expect(within(location).getByText(mapProfile.location.fullAddress)).toBeVisible()
    await expect(within(location).queryByRole('button')).not.toBeInTheDocument()
    await expect(
      within(location).queryByRole('region', { name: (name) => name.includes(mapProfile.clinicName) }),
    ).not.toBeInTheDocument()
  },
}
export const TwoPhotos: Story = { args: { data: { ...data, galleryImages: data.galleryImages.slice(0, 2) } } }
export const ThreePhotos: Story = { args: { data: { ...data, galleryImages: data.galleryImages.slice(0, 3) } } }
export const FourPhotos: Story = { args: { data: { ...data, galleryImages: data.galleryImages.slice(0, 4) } } }
export const Gallery320: Story = withViewportStory(Gallery, 'public320', 'Gallery / 320')
export const Gallery375: Story = withViewportStory(Gallery, 'public375', 'Gallery / 375')
export const Gallery640: Story = withViewportStory(Gallery, 'public640', 'Gallery / 640')
export const Gallery768: Story = withViewportStory(Gallery, 'public768', 'Gallery / 768')
export const Gallery1024: Story = withViewportStory(Gallery, 'public1024', 'Gallery / 1024')
export const Gallery1280: Story = withViewportStory(Gallery, 'public1280', 'Gallery / 1280')
