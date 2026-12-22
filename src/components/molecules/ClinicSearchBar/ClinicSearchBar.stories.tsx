import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ActionDisplay, EVENT_ID } from 'storybook/actions'
import { addons } from 'storybook/preview-api'
import { expect, userEvent, within } from 'storybook/test'
import * as React from 'react'

import {
  ClinicSearchBar,
  type ClinicSearchBarProps,
  type ClinicSearchValues,
} from '@/components/molecules/ClinicSearchBar'

type ControlledClinicSearchBarProps = Omit<ClinicSearchBarProps, 'values' | 'onValuesChange'> & {
  initialValues?: Partial<ClinicSearchValues>
}

function ControlledClinicSearchBar({ initialValues, ...props }: ControlledClinicSearchBarProps) {
  const [values, setValues] = React.useState<ClinicSearchValues>({
    service: initialValues?.service ?? '',
    location: initialValues?.location ?? '',
    budget: initialValues?.budget ?? '',
  })

  return <ClinicSearchBar {...props} values={values} onValuesChange={setValues} />
}

const meta: Meta<typeof ControlledClinicSearchBar> = {
  title: 'Domain/Clinic/Molecules/ClinicSearchBar',
  component: ControlledClinicSearchBar,
  tags: ['autodocs', 'domain:clinic', 'layer:molecule', 'status:stable', 'used-in:route:/'],
  parameters: {
    docs: {
      description: {
        component:
          'Compound search interface for finding clinics by service, location, and budget. Parent-controlled component with three combobox inputs and submit handler.',
      },
    },
  },
  argTypes: {
    onSearch: { action: 'onSearch' },
  },
}

export default meta
type Story = StoryObj<typeof ControlledClinicSearchBar>

const actionEvent: typeof EVENT_ID = 'storybook/actions/action-event'
const selectedService = { label: 'Nose Job', value: 'nose-job' }

const defaultServiceOptions = [
  selectedService,
  { label: 'Hair Transplant', value: 'hair-transplant' },
  { label: 'Teeth Whitening', value: 'teeth-whitening' },
  { label: 'LASIK', value: 'lasik' },
]

const defaultLocationOptions = [
  { label: 'Istanbul', value: 'istanbul' },
  { label: 'Antalya', value: 'antalya' },
  { label: 'Izmir', value: 'izmir' },
  { label: 'Ankara', value: 'ankara' },
]

export const Default: Story = {
  args: {
    serviceOptions: defaultServiceOptions,
    locationOptions: defaultLocationOptions,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const service = canvas.getByRole('combobox', { name: 'Service' })
    const { label, value } = selectedService
    const submit = canvas.getByRole('button', { name: 'Find my Doctor!' })

    await expect(service).toBeVisible()
    await expect(canvas.getByRole('combobox', { name: 'Location' })).toBeVisible()
    await expect(canvas.getByRole('spinbutton')).toBeVisible()
    await expect(submit).toBeVisible()

    await userEvent.click(service)
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await page.findByRole('option', { name: label }))
    const channel = addons.getChannel()
    const submissions: unknown[] = []
    const recordSearch = ({ data }: ActionDisplay) => {
      if (data.name === 'onSearch') {
        submissions.push(data.args)
      }
    }

    channel.on(actionEvent, recordSearch)
    try {
      await userEvent.click(submit)
      await expect(submissions).toEqual([{ service: value, location: '', budget: '' }])
    } finally {
      channel.off(actionEvent, recordSearch)
    }

    await expect(service).toHaveTextContent(label)
    await expect(service).toHaveAttribute('aria-expanded', 'false')
  },
}

export const WithDefaultValues: Story = {
  args: {
    serviceOptions: defaultServiceOptions,
    locationOptions: defaultLocationOptions,
    initialValues: {
      service: 'hair-transplant',
      location: 'istanbul',
      budget: '5000',
    },
  },
}

export const EmptyOptions: Story = {
  args: {
    serviceOptions: [],
    locationOptions: [],
  },
}
