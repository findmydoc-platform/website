import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import * as React from 'react'

import { SortControl } from '@/components/molecules/SortControl'
import { type SortOption } from '@/utilities/listingComparison/sort'

const meta = {
  title: 'Shared/Molecules/SortControl',
  component: SortControl,
  tags: ['autodocs', 'domain:shared', 'layer:molecule', 'status:stable', 'used-in:shared'],
} satisfies Meta<typeof SortControl>

export default meta
type Story = StoryObj<typeof meta>

const sortOptions = [
  { value: 'rank' as const, label: 'Synthetic order A' },
  { value: 'price-asc' as const, label: 'Synthetic order B' },
]

export const Default: Story = {
  args: {
    label: 'Sort',
    options: sortOptions,
    value: 'rank' satisfies SortOption,
    onValueChange: () => undefined,
  },
  render: (args) => {
    const initialValue = (args.value ?? 'rank') as SortOption
    const [value, setValue] = React.useState<SortOption>(initialValue)

    return (
      <SortControl
        value={value}
        onValueChange={(v: SortOption) => setValue(v)}
        options={sortOptions}
        label={args.label}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    const trigger = canvas.getByRole('combobox', { name: /sort/i })

    await userEvent.click(trigger)
    const priceOption = await body.findByRole('option', { name: 'Synthetic order B' })
    await userEvent.click(priceOption)

    expect(trigger).toHaveTextContent('Synthetic order B')
  },
}
