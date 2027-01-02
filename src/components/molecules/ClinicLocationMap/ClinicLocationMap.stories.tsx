import { getClinicLocationMapCopy } from '@/stories/fixtures/clinicProfileCopy'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ClinicLocationMapFixture } from '@/stories/fixtures/clinicLocationMap'
import { ClinicLocationMap } from './index'

const meta = {
  title: 'Domain/Clinic/Molecules/ClinicLocationMap',
  component: ClinicLocationMap,
  render: ({ copy: _copy, status, zoom, ...args }) => (
    <ClinicLocationMapFixture key={`${status}:${zoom}`} status={status} zoom={zoom} {...args} />
  ),
  argTypes: { copy: { control: false }, showCenterMarker: { control: false } },
  args: {
    clinicName: 'Kordon Care Clinic',
    copy: getClinicLocationMapCopy('en', 'Kordon Care Clinic', false, 13, 16),
    viewport: undefined,
    status: 'ready',
    zoom: 13,
    minZoom: 12,
    maxZoom: 16,
    onZoom: fn(),
    onRetry: fn(),
    className: 'h-[340px]',
  },
  decorators: [
    (Story) => (
      <div
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
        }}
      >
        <Story />
      </div>
    ),
  ],
  parameters: { layout: 'padded' },
  tags: ['autodocs', 'domain:clinic', 'layer:molecule', 'status:experimental', 'used-in:route:/clinics/[slug]'],
} satisfies Meta<typeof ClinicLocationMap>

export default meta
type Story = StoryObj<typeof meta>

export const Preview: Story = {
  args: { onExpand: fn() },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'View location' }))
    await expect(args.onExpand).toHaveBeenCalledTimes(1)
  },
}
export const Expanded: Story = {
  args: { className: 'h-[min(65dvh,520px)]', zoom: 15 },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    const zoomIn = canvas.getByRole('button', { name: 'Zoom in' })
    zoomIn.focus()
    await userEvent.keyboard('{Enter}')
    await expect(zoomIn).toHaveAttribute('aria-disabled', 'true')
    await expect(zoomIn).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onZoom).toHaveBeenCalledTimes(1)
    await expect(args.onZoom).toHaveBeenCalledWith(1)
    await userEvent.tab()
    const zoomOut = canvas.getByRole('button', { name: 'Zoom out' })
    await expect(zoomOut).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(zoomIn).toHaveAttribute('aria-disabled', 'false')
  },
}

export const Loading: Story = { args: { status: 'loading' } }
export const Unavailable: Story = { args: { status: 'error' } }
export const MapRecovery: Story = {
  args: { status: 'error', onRetry: fn() },
  play: async ({ args, canvasElement }) => {
    const map = within(canvasElement).getByRole('region', { name: `Interactive map of ${args.clinicName}` })
    const retry = within(map).getByRole('button', { name: 'Try again' })
    retry.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await expect(map).toHaveFocus()
    await expect(retry).not.toBeInTheDocument()
  },
}

export const EmbeddedMapFooter: Story = {
  args: {
    viewport: (
      <div role="img" aria-label="Embedded map" className="absolute inset-0 bg-muted">
        <span className="absolute inset-x-0 bottom-0 bg-card text-right text-xs">Map provider footer</span>
      </div>
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const map = canvas.getByRole('img', { name: 'Embedded map' })
    const attribution = canvas.getByRole('link', { name: /OpenStreetMap/ })
    await expect(attribution.getBoundingClientRect().top).toBeGreaterThanOrEqual(map.getBoundingClientRect().bottom)
    canvas.getByRole('button', { name: 'Zoom out' }).focus()
    await userEvent.tab()
    await expect(attribution).toHaveFocus()
  },
}
