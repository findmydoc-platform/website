import type { CollectionConfig } from 'payload'
import { platformOnlyFieldAccess } from '@/access/fieldAccess'
import { isPatient, isOwnPatient } from '@/access/isPatient'
import { enforceSupabaseIdentityInvariant } from '@/auth/hooks/enforceSupabaseIdentityInvariant'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { stableIdBeforeChangeHook, stableIdField } from '@/collections/common/stableIdField'
import { anonymizePatientReviewAuthorsBeforeDeleteHook } from './hooks/anonymizePatientReviewAuthors'
import { patientSupabaseCreateHook } from './hooks/patientSupabaseCreate'
import { patientSupabaseDeleteHook } from './hooks/patientSupabaseDelete'
import { requireInquiryIdentityScrubBeforePatientDeleteHook } from './hooks/requireInquiryIdentityScrub'

const patientIdentityFieldAccess = { update: platformOnlyFieldAccess }

export const Patients: CollectionConfig = {
  slug: 'patients',
  auth: {
    useSessions: false,
    disableLocalStrategy: true,
  },
  admin: {
    hidden: false,
    group: 'User Management',
    useAsTitle: 'email',
    defaultColumns: ['email', 'firstName', 'lastName'],
    description: 'Patient profiles for appointments and reviews',
  },
  access: {
    unlock: () => false,
    read: ({ req }) => {
      if (isPlatformStaff({ req })) return true

      if (isPatient({ req })) {
        return {
          id: {
            equals: req.user?.id,
          },
        }
      }

      return false
    },
    create: isPlatformStaff,
    update: ({ req, id }) => {
      if (isPlatformStaff({ req })) return true
      return isOwnPatient({ req, id })
    },
    delete: isPlatformStaff,
  },
  hooks: {
    beforeChange: [stableIdBeforeChangeHook, patientSupabaseCreateHook, enforceSupabaseIdentityInvariant],
    beforeDelete: [
      requireInquiryIdentityScrubBeforePatientDeleteHook,
      anonymizePatientReviewAuthorsBeforeDeleteHook,
      patientSupabaseDeleteHook,
    ],
  },
  fields: [
    stableIdField(),
    {
      name: 'email',
      type: 'email',
      access: patientIdentityFieldAccess,
      label: 'Email',
      required: true,
      unique: true,
    },
    {
      name: 'supabaseUserId',
      label: 'Supabase User ID',
      type: 'text',
      access: patientIdentityFieldAccess,
      required: false,
      unique: true,
      admin: {
        readOnly: true,
        hidden: true,
      },
      index: true,
    },
    {
      name: 'firstName',
      type: 'text',
      label: 'First Name',
      required: true,
      admin: {
        description: 'Given name',
      },
    },
    {
      name: 'lastName',
      type: 'text',
      label: 'Last Name',
      required: true,
      admin: {
        description: 'Family name',
      },
    },
    {
      name: 'dateOfBirth',
      type: 'date',
      label: 'Date of Birth',
      admin: {
        description: 'Birth date',
      },
    },
    {
      name: 'gender',
      type: 'select',
      label: 'Gender',
      options: [
        { label: 'Male', value: 'male' },
        { label: 'Female', value: 'female' },
        { label: 'Other', value: 'other' },
        { label: 'Not specified', value: 'not_specified' },
      ],
      admin: {
        description: 'Gender identity',
      },
    },
    {
      name: 'phoneNumber',
      type: 'text',
      label: 'Phone Number',
      admin: {
        description: 'Phone number',
      },
    },
    {
      name: 'address',
      type: 'text',
      label: 'Address',
      admin: {
        description: 'Home address',
      },
    },
    {
      name: 'country',
      type: 'relationship',
      label: 'Country',
      relationTo: 'countries',
      admin: {
        description: 'Country of residence',
      },
    },
    {
      name: 'language',
      type: 'select',
      label: 'Preferred Language',
      options: [
        { label: 'English', value: 'en' },
        { label: 'German', value: 'de' },
        { label: 'French', value: 'fr' },
        { label: 'Spanish', value: 'es' },
        { label: 'Arabic', value: 'ar' },
        { label: 'Russian', value: 'ru' },
        { label: 'Chinese', value: 'zh' },
      ],
      defaultValue: 'en',
      admin: {
        description: 'Language for messages',
      },
    },
    {
      name: 'profileImage',
      type: 'upload',
      label: 'Profile Image',
      relationTo: 'userProfileMedia',
      admin: {
        description: 'Profile photo',
      },
    },
  ],
  timestamps: true,
}
