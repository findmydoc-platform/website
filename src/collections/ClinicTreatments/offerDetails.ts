import type { ArrayField, GroupField } from 'payload'

const list = (name: 'includedServices' | 'processSteps', label: string): ArrayField => ({
  type: 'array',
  name,
  label,
  maxRows: 15,
  admin: { description: 'List the items in the order patients should see them.' },
  fields: [
    {
      name: 'text',
      type: 'text',
      required: true,
      maxLength: 200,
      hooks: {
        beforeValidate: [({ value }) => (typeof value === 'string' ? value.replace(/[\r\n]+/gu, ' ').trim() : value)],
      },
    },
  ],
})

export const offerDetails: GroupField = {
  name: 'offerDetails',
  label: 'Clinic offer details',
  type: 'group',
  admin: {
    description: 'Describe this clinic’s offer. These details appear separately from the catalogue description.',
  },
  fields: [
    { name: 'summary', type: 'textarea', maxLength: 1000 },
    list('includedServices', 'Included services'),
    list('processSteps', 'Process steps'),
    { name: 'duration', type: 'text', maxLength: 200 },
    { name: 'careCoordination', type: 'textarea', maxLength: 1000 },
    { name: 'aftercare', type: 'textarea', maxLength: 1000 },
    { name: 'exclusions', type: 'textarea', maxLength: 1000 },
  ],
}
