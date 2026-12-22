import { languageOptions } from '../common/selectionOptions'
import type { GroupField, SelectField } from 'payload'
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

const languageField = (owner: string, name: string, label: string, suffix: string): SelectField => ({
  name,
  label,
  type: 'select',
  hasMany: true,
  dbName: `${owner}_${suffix}`,
  enumName: `enum_${owner}_${suffix}`,
  options: languageOptions,
})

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
    {
      name: 'arrival',
      type: 'group',
      label: 'Arrival & transfers',
      fields: [
        {
          name: 'airportTravelMinutes',
          type: 'number',
          min: 0,
          label: 'Travel time from the airport in minutes',
          admin: { step: 1 },
          validate: (value: number | null | undefined) =>
            value == null ||
            (Number.isSafeInteger(value) && value >= 0) ||
            'Enter a whole number of minutes, zero or more.',
        },
        { name: 'airportTransfer', type: 'checkbox' },
        { name: 'transferConditions', type: 'textarea', maxLength: 1000 },
        { name: 'directions', type: 'textarea', maxLength: 1000 },
      ],
    },
    {
      name: 'internationalCare',
      type: 'group',
      label: 'International patient support',
      fields: [
        languageField(owner, 'coordinationLanguages', 'Patient coordination', 'coordination'),
        languageField(owner, 'writtenPlanLanguages', 'Written care plans', 'written_plans'),
        { name: 'interpretationAvailable', type: 'checkbox' },
        languageField(owner, 'interpretationLanguages', 'Interpretation languages', 'interpretation'),
        { name: 'supportNotes', type: 'textarea', maxLength: 1000 },
      ],
    },
  ],
})
