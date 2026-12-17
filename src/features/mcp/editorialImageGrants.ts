import type { GroupField } from 'payload'

export const editorialImageGrantField: GroupField = {
  type: 'group',
  name: 'blogMedia',
  label: false,
  fields: [
    {
      type: 'checkbox',
      name: 'upload',
      label: 'Upload editorial images',
      defaultValue: false,
      admin: { description: 'Upload an image with alt text. Limit of 3.1 MB per file.' },
    },
  ],
}
