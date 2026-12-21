import type { GroupField } from 'payload'
import { platformOnlyFieldAccess } from '@/access/fieldAccess'

export const clinicFacilityOptions = [
  { label: 'Guest Wi-Fi', value: 'wifi' },
  { label: 'Private rooms', value: 'privateRooms' },
  { label: 'Companions welcome', value: 'companions' },
] as const

export const clinicAccessibilityOptions = [
  { label: 'Step-free entrance', value: 'stepFreeEntrance' },
  { label: 'Lift access', value: 'lift' },
  { label: 'Accessible toilet', value: 'accessibleToilet' },
] as const

export const visitInformationField = (owner: 'clinics' | 'clinic_profile_drafts'): GroupField => ({
  name: 'visitInformation',
  label: 'Facilities & patient services',
  type: 'group',
  access: owner === 'clinics' ? { create: platformOnlyFieldAccess, update: platformOnlyFieldAccess } : undefined,
  fields: [
    {
      name: 'facilities',
      type: 'group',
      label: 'Facilities & access',
      fields: [
        {
          name: 'attributes',
          label: 'Facilities',
          type: 'select',
          hasMany: true,
          dbName: `${owner}_facilities`,
          enumName: `enum_${owner}_facilities`,
          options: [...clinicFacilityOptions],
        },
        {
          name: 'accessibility',
          type: 'select',
          hasMany: true,
          dbName: `${owner}_accessibility`,
          enumName: `enum_${owner}_accessibility`,
          options: [...clinicAccessibilityOptions],
        },
        {
          name: 'inpatientBeds',
          type: 'number',
          min: 0,
          admin: { step: 1, description: 'Leave blank if the clinic has not provided a bed count.' },
          validate: (value: number | null | undefined) =>
            value == null ||
            (Number.isSafeInteger(value) && value >= 0) ||
            'Enter a whole number of beds, zero or more.',
        },
      ],
    },
  ],
})
