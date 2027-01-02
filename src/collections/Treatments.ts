import { guardTreatmentDelete, guardTreatmentTrash, scopeCatalogueRemoval } from '@/features/clinicPairs/catalogue'
import { CollectionConfig } from 'payload'
import { guardPreparedSelection } from '@/features/inquiryPreparations/deletionGuard'
import { computedOnlyFieldAccess, platformOnlyFieldAccess } from '@/access/fieldAccess'
import { anyone } from '@/access/anyone'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { stableIdBeforeChangeHook, stableIdField } from './common/stableIdField'
import { revalidateTreatmentChange, revalidateTreatmentDelete } from '@/hooks/revalidateClinicSurfaces'

export const Treatments: CollectionConfig<'treatments'> = {
  slug: 'treatments',
  defaultPopulate: {
    name: true,
    displayName: true,
    averagePrice: true,
    averageRating: true,
    medicalSpecialty: true,
  },
  admin: {
    group: 'Medical Network',
    useAsTitle: 'name',
    defaultColumns: ['name', 'description', 'averagePrice'],
    description: 'Treatments offered by clinics, with pricing and ratings',
  },
  access: {
    read: anyone,
    create: isPlatformStaff,
    update: isPlatformStaff,
    delete: isPlatformStaff,
  },
  hooks: {
    beforeOperation: [scopeCatalogueRemoval],
    beforeChange: [stableIdBeforeChangeHook, guardTreatmentTrash],
    beforeDelete: [guardTreatmentDelete, guardPreparedSelection],
    afterChange: [revalidateTreatmentChange],
    afterDelete: [revalidateTreatmentDelete],
  },
  timestamps: true,
  trash: true,
  fields: [
    stableIdField(),
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Treatment Details',
          fields: [
            {
              name: 'name',
              type: 'text',
              required: true,
              admin: {
                description: 'Treatment name shown to patients',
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
              name: 'tags',
              type: 'relationship',
              relationTo: 'tags',
              hasMany: true,
              admin: {
                description: 'Tags for this treatment',
              },
            },
            {
              name: 'description',
              type: 'richText',
              required: true,
              admin: {
                description: 'Original explanation of the treatment, shared across languages.',
              },
            },
            {
              name: 'localizedDescription',
              type: 'richText',
              localized: true,
              admin: {
                description: 'Explain the treatment in the selected language.',
              },
            },
            {
              name: 'medicalSpecialty',
              type: 'relationship',
              relationTo: 'medical-specialties',
              required: true,
              admin: {
                description: 'Specialty this treatment belongs to',
              },
            },
            {
              name: 'averagePrice',
              label: 'Average Price (EUR)',
              access: { read: platformOnlyFieldAccess },
              type: 'number',
              required: false,
              admin: {
                readOnly: true,
                description:
                  'Internal average across active offers, including clinics and doctors awaiting publication',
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
              },
            },
          ],
        },
        {
          label: 'Associated Clinics',
          description: 'Clinics that offer this treatment',
          fields: [
            {
              name: 'Clinics',
              type: 'join',
              collection: 'clinictreatments',
              on: 'treatment',
              admin: {
                defaultColumns: ['clinic', 'price', 'active'],
                description: 'Clinics that offer this treatment',
                allowCreate: true,
              },
            },
          ],
        },
        {
          label: 'Associated Doctors',
          description: 'Doctors who offer this treatment',
          fields: [
            {
              name: 'Doctors',
              type: 'join',
              collection: 'doctortreatments',
              on: 'treatment',
              admin: {
                defaultColumns: ['doctor', 'specializationLevel'],
                description: 'Doctors who offer this treatment',
                allowCreate: true,
              },
            },
          ],
        },
      ],
    },
  ],
}
