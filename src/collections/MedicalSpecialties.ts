import { CollectionConfig } from 'payload'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { anyone } from '@/access/anyone'
import { stableIdBeforeChangeHook, stableIdField } from './common/stableIdField'
import { enforceTwoLevelHierarchy } from './MedicalSpecialties/hooks/enforceTwoLevelHierarchy'
import { fallbackMedicalSpecialtyIconKey, medicalSpecialtyIconOptions } from '@/utilities/medicalSpecialties/iconKeys'
import { revalidateMedicalSpecialtyChange, revalidateMedicalSpecialtyDelete } from '@/hooks/revalidateClinicSurfaces'
import { buildMedicalSpecialtyParentFilter } from './MedicalSpecialties/parentEligibility'

export const MedicalSpecialties: CollectionConfig = {
  slug: 'medical-specialties',
  admin: {
    group: 'Medical Network',
    useAsTitle: 'name',
    defaultColumns: ['name', 'parentSpecialty', 'updatedAt'],
    description: 'Medical specialties used to organize doctors and treatments',
  },
  access: {
    read: anyone,
    create: isPlatformStaff,
    update: isPlatformStaff,
    delete: isPlatformStaff,
  },
  hooks: {
    beforeChange: [stableIdBeforeChangeHook, enforceTwoLevelHierarchy],
    afterChange: [revalidateMedicalSpecialtyChange],
    afterDelete: [revalidateMedicalSpecialtyDelete],
  },
  trash: true,
  fields: [
    {
      name: 'taxonomyGuidance',
      type: 'ui',
      admin: {
        components: {
          Field: '@/components/organisms/MedicalSpecialtiesAdminGuidance',
        },
      },
    },
    stableIdField(),
    {
      name: 'name',
      type: 'text',
      required: true,
      admin: {
        description: 'Specialty name',
      },
    },
    {
      name: 'displayName',
      type: 'text',
      localized: true,
      admin: {
        description: 'Patient-facing label in the selected language',
      },
    },
    {
      name: 'description',
      type: 'textarea',
      required: false,
      admin: {
        description: 'Original explanation of the specialty, shared across languages.',
      },
    },
    {
      name: 'localizedDescription',
      type: 'textarea',
      localized: true,
      admin: {
        description: 'Explain the specialty in the selected language.',
      },
    },
    {
      name: 'iconKey',
      type: 'select',
      required: true,
      defaultValue: fallbackMedicalSpecialtyIconKey,
      options: [...medicalSpecialtyIconOptions],
      admin: {
        description: 'Icon shown for this specialty in public category cards',
      },
    },
    {
      name: 'featureImage',
      type: 'relationship',
      relationTo: 'platformContentMedia',
      required: false,
      admin: {
        description: 'Image shown for this specialty',
      },
    },
    {
      name: 'parentSpecialty',
      type: 'relationship',
      relationTo: 'medical-specialties',
      required: false,
      admin: {
        position: 'sidebar',
        description: 'Top-level specialty this entry belongs under',
      },
      filterOptions: ({ id }) => buildMedicalSpecialtyParentFilter(id),
    },
    {
      name: 'doctorLinks',
      label: 'Doctors in This Specialty',
      type: 'join',
      collection: 'doctorspecialties',
      on: 'medicalSpecialty',
      admin: {
        defaultColumns: ['doctor', 'specializationLevel', 'certifications'],
        description: 'Doctors in this specialty',
        allowCreate: true,
      },
    },
  ],
}
