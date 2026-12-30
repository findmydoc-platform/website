import {
  doctorSourceAccess,
  doctorCreateAccess,
  doctorPublicRead,
  guardDoctorOperation,
  guardDoctorPairDelete,
  guardDoctorChange,
  verifyDoctorOperation,
} from '@/features/doctorProfiles/authorization'
import { slugField } from '@/fields/slugField'
import { CollectionConfig } from 'payload'
import { guardPreparedSelection } from '@/features/inquiryPreparations/deletionGuard'
import { languageOptions } from './common/selectionOptions'
import { generateFullName } from '@/utilities/nameUtils'
import { computedOnlyFieldAccess } from '@/access/fieldAccess'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { guardMcpTrash } from '@/access/mcpTrashAccess'
import { stableIdBeforeChangeHook, stableIdField } from './common/stableIdField'
import { revalidateDoctorChange, revalidateDoctorDelete } from '@/hooks/revalidateClinicSurfaces'
import { beforeChangeValidateDoctorProfileImage } from '@/hooks/doctorProfileImageOwnership'
import { buildDoctorProfileImageFilter } from './doctors/profileImageEligibility'

export const doctorTitles = [
  { label: 'Dr.', value: 'dr' },
  { label: 'Specialist Dr.', value: 'specialist' },
  { label: 'Surgeon Dr.', value: 'surgeon' },
  { label: 'Assoc. Prof. Dr.', value: 'assoc_prof' },
  { label: 'Prof. Dr.', value: 'prof_dr' },
]

const doctorGenderOptions = [
  { label: 'Female', value: 'female' },
  { label: 'Male', value: 'male' },
]

export const Doctors: CollectionConfig<'doctors'> = {
  slug: 'doctors',
  defaultPopulate: {
    fullName: true,
    firstName: true,
    lastName: true,
    slug: true,
    gender: true,
    active: true,
    averageRating: true,
    profileImage: true,
  },
  admin: {
    group: 'Medical Network',
    useAsTitle: 'fullName',
    defaultColumns: ['fullName', 'specialization', 'clinic', 'active'],
    description: 'Doctor profiles with specialties, languages, and experience',
  },
  access: {
    read: doctorPublicRead,
    create: doctorCreateAccess,
    update: doctorSourceAccess(),
    delete: isPlatformStaff,
  },
  hooks: {
    beforeOperation: [guardMcpTrash, guardDoctorOperation],
    beforeDelete: [guardDoctorPairDelete, guardPreparedSelection],
    afterOperation: [
      async (args) => {
        await verifyDoctorOperation({ ...args, result: args.result as unknown })
        return args.result
      },
    ],
    beforeChange: [stableIdBeforeChangeHook, guardDoctorChange, beforeChangeValidateDoctorProfileImage],
    afterChange: [revalidateDoctorChange],
    afterDelete: [revalidateDoctorDelete],
  },
  trash: true,
  fields: [
    stableIdField(),
    {
      name: 'title',
      type: 'select',
      options: doctorTitles,
      admin: {
        description: "Title before the doctor's name",
      },
    },
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: false,
      required: true,
      admin: {
        description: 'Show this doctor on public clinic pages',
        position: 'sidebar',
      },
    },
    {
      name: 'averageRating',
      type: 'number',
      min: 0,
      max: 5,
      access: {
        create: computedOnlyFieldAccess,
        update: computedOnlyFieldAccess,
      },
      admin: {
        description: 'Average patient rating',
        readOnly: true,
        position: 'sidebar',
      },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'firstName',
          type: 'text',
          required: true,
          admin: {
            width: '35%',
          },
        },
        {
          name: 'lastName',
          type: 'text',
          required: true,
          admin: {
            width: '35%',
          },
        },
        {
          name: 'gender',
          type: 'select',
          options: doctorGenderOptions,
          required: true,
          admin: {
            width: '30%',
            description: 'Doctor gender',
          },
        },
      ],
    },
    {
      name: 'fullName',
      type: 'text',
      required: true,
      admin: {
        readOnly: true,
        description: 'Full name',
        hidden: true,
      },
      hooks: {
        beforeValidate: [
          ({ siblingData }) => {
            const titleOption = doctorTitles.find((t) => t.value === siblingData?.title)
            const titleLabel = titleOption ? titleOption.label : undefined
            const baseName = generateFullName(undefined, siblingData?.firstName, siblingData?.lastName)
            return titleLabel ? `${titleLabel} ${baseName}` : baseName
          },
        ],
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Profile & Biography',
          fields: [
            {
              name: 'biography',
              label: 'Default biography',
              type: 'textarea',
              required: false,
              admin: {
                description: 'Short doctor bio',
              },
            },
            {
              name: 'localizedBiography',
              label: 'Biography',
              type: 'textarea',
              localized: true,
              admin: { description: 'Public biography in the selected language' },
            },
            {
              name: 'profileImage',
              type: 'upload',
              relationTo: 'doctorMedia',
              required: false,
              admin: {
                description: 'Save the doctor first, then select an image owned by this doctor and clinic.',
              },
              filterOptions: ({ data, id }) => buildDoctorProfileImageFilter({ clinicId: data?.clinic, doctorId: id }),
            },
          ],
        },
        {
          label: 'Qualifications & Clinic',
          fields: [
            {
              name: 'clinic',
              type: 'relationship',
              relationTo: 'clinics',
              required: true,
              hasMany: false,
              admin: {
                description: 'Clinic where the doctor works',
                condition: (_data, _siblingData, { user }) => !(user && user.collection === 'clinicStaff'),
              },
            },
            {
              name: 'qualifications',
              type: 'text',
              hasMany: true,
              required: true,
              admin: {
                description: 'Degrees and certifications',
              },
            },
            {
              name: 'qualificationTranslations',
              type: 'array',
              localized: true,
              admin: {
                description:
                  'Translate descriptive wording only. Keep official degrees and certificate names unchanged.',
              },
              fields: [
                {
                  name: 'original',
                  type: 'text',
                  required: true,
                  admin: { description: 'Copy the exact qualification from the list above.' },
                },
                {
                  name: 'label',
                  type: 'text',
                  required: true,
                  admin: { description: 'Enter the wording patients should see in this language.' },
                },
              ],
            },
            {
              name: 'experienceYears',
              label: 'Years of Experience',
              type: 'number',
              min: 0,
              required: false,
              validate: (value: unknown) => {
                if (value === null || value === undefined) return true
                if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return true
                return 'Experience years must be a non-negative whole number'
              },
              admin: {
                description: 'How many years the doctor has practiced',
              },
            },
            {
              name: 'languages',
              type: 'select',
              options: languageOptions,
              hasMany: true,
              required: true,
              admin: {
                description: 'Languages the doctor speaks',
              },
            },
          ],
        },
        {
          label: 'Specialties & Treatments',
          fields: [
            {
              name: 'treatments',
              type: 'join',
              collection: 'doctortreatments',
              on: 'doctor',
              admin: {
                defaultColumns: ['treatment', 'specializationLevel'],
                description: 'Treatments this doctor offers',
                allowCreate: true,
              },
            },
            {
              name: 'specialties',
              type: 'join',
              collection: 'doctorspecialties',
              on: 'doctor',
              admin: {
                defaultColumns: ['medicalSpecialty', 'specializationLevel', 'certifications'],
                description: 'Specialties this doctor offers',
                allowCreate: true,
              },
            },
          ],
        },
      ],
    },
    slugField({
      fieldToUse: 'fullName',
    }),
  ],
}
