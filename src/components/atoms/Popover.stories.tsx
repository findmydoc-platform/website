import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'
import { Button } from '@/components/atoms/button'

const meta = {
  title: 'Shared/Atoms/Popover',
  component: Popover,
  tags: ['autodocs', 'domain:shared', 'layer:atom', 'status:stable', 'used-in:shared'],
} satisfies Meta<typeof Popover>

export default meta
type Story = StoryObj<typeof meta>

const ClinicsPopover = () => (
  <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline">Filter clinics</Button>
    </PopoverTrigger>
    <PopoverContent>
      <div className="space-y-2 text-sm">
        <p className="font-semibold">Popular filters</p>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Listed services</li>
          <li>Multilingual staff</li>
          <li>Rehab programs</li>
        </ul>
      </div>
    </PopoverContent>
  </Popover>
)

const ClinicsPopoverRight = () => (
  <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline">Filter clinics</Button>
    </PopoverTrigger>
    <PopoverContent side="right" align="start">
      <div className="space-y-2 text-sm">
        <p className="font-semibold">Popular filters</p>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Listed services</li>
          <li>Multilingual staff</li>
          <li>Rehab programs</li>
        </ul>
      </div>
    </PopoverContent>
  </Popover>
)

const popoverPlay: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement)
  const trigger = canvas.getByRole('button', { name: 'Filter clinics' })

  await userEvent.click(trigger)

  const body = within(document.body)
  expect(body.getByText('Popular filters')).toBeInTheDocument()
}

export const Default: Story = {
  render: () => <ClinicsPopover />,
  play: popoverPlay,
}

export const SideRight: Story = {
  render: () => <ClinicsPopoverRight />,
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Filter clinics' })

    await userEvent.click(trigger)

    const dialog = await within(document.body).findByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(within(dialog).getByText('Popular filters')).toBeVisible()

    await waitFor(() => {
      const triggerBounds = trigger.getBoundingClientRect()
      const dialogBounds = dialog.getBoundingClientRect()
      expect(dialogBounds.left).toBeGreaterThanOrEqual(triggerBounds.right)
      expect(Math.abs(dialogBounds.top - triggerBounds.top)).toBeLessThanOrEqual(1)
    })
  },
}
