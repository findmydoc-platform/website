import type { CollapsibleField, Field, GroupField } from 'payload'

import type { TaskGrantSection } from './taskTools'

const permissionComponents = '@/app/(payload)/components/McpPermissionFields'
const legacyCustomToolsGroup = 'payload-mcp-tool'
const legacyReadOnly = ['pages', 'clinicGroups', 'clinicMedia', 'doctorMedia', 'cities', 'reviews']
const legacyReadWrite = [
  'posts',
  'clinics',
  'doctors',
  'treatments',
  'medicalSpecialties',
  'accreditation',
  'categories',
  'tags',
  'countries',
  'clinictreatments',
  'doctortreatments',
  'doctorspecialties',
]

function legacyGrantGroup(name: string, grants: string[]): GroupField {
  return {
    name,
    type: 'group',
    admin: { hidden: true },
    fields: grants.map((grant) => ({ name: grant, type: 'checkbox', defaultValue: false })),
  }
}

// Keep the existing columns for the previous application version. Only task grants authorize tools.
const legacyGrantFields = [
  ...legacyReadOnly.map((name) => legacyGrantGroup(name, ['find'])),
  ...legacyReadWrite.map((name) => legacyGrantGroup(name, ['find', 'create', 'update'])),
  legacyGrantGroup('blogMedia', ['upload']),
  legacyGrantGroup('clinicOnboarding', ['read', 'create', 'correct', 'decide']),
  legacyGrantGroup(legacyCustomToolsGroup, [
    'trashClinic',
    'trashDoctor',
    'deleteClinicTreatment',
    'deleteDoctorTreatment',
    'deleteDoctorSpecialty',
    'publishClinicGalleryImage',
    'uploadClinicGalleryImage',
    'uploadDoctorImage',
    'readDoctorImage',
    'updateDoctorImage',
    'deleteClinicImage',
    'deleteDoctorImage',
    'readClinicGallery',
    'saveClinicGallery',
  ]),
]

function taskGrantSection({ name, label, description, grants }: TaskGrantSection): CollapsibleField {
  return {
    type: 'collapsible',
    label,
    admin: {
      description,
      initCollapsed: true,
      components: { Field: `${permissionComponents}#McpPermissionSection` },
    },
    fields: [
      {
        name,
        type: 'group',
        label: false,
        admin: { components: { Field: `${permissionComponents}#McpPermissionGroup` } },
        fields: Object.entries(grants).map(([fieldName, grant]) => ({
          name: fieldName,
          type: 'checkbox',
          label: grant.label,
          defaultValue: false,
          admin: {
            description: grant.description,
            components: { Field: `${permissionComponents}#McpPermissionCheckbox` },
          },
        })),
      },
    ],
  }
}

export function buildMcpApiKeyFields(fields: Field[], taskSections: readonly TaskGrantSection[]): Field[] {
  // Payload generates one checkbox per custom tool. The groups below store per-action grants instead.
  const keyFields = fields.filter(
    (field) =>
      field.type !== 'collapsible' ||
      !field.fields.some((child) => child.type === 'group' && 'name' in child && child.name === legacyCustomToolsGroup),
  )
  return [...keyFields, ...legacyGrantFields, ...taskSections.map(taskGrantSection)]
}
