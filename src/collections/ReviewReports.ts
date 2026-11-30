import type { CollectionConfig } from 'payload'

import { computedOnlyFieldAccess } from '@/access/fieldAccess'
import { isPlatformStaff } from '@/access/isPlatformStaff'

/** Patient intake for platform moderation. A report does not update the review. */
export const ReviewReports: CollectionConfig = {
  slug: 'reviewReports',
  labels: { singular: 'Review report', plural: 'Review reports' },
  admin: {
    description: 'Patient reports awaiting review by the platform moderation team.',
    defaultColumns: ['review', 'status', 'createdAt'],
  },
  defaultSort: '-createdAt',
  access: {
    admin: ({ req }) => isPlatformStaff({ req }) === true,
    create: () => false,
    read: isPlatformStaff,
    update: isPlatformStaff,
    delete: isPlatformStaff,
  },
  graphQL: false,
  lockDocuments: false,
  trash: true,
  indexes: [{ fields: ['review', 'reporter'], unique: true }],
  fields: [
    {
      name: 'review',
      type: 'relationship',
      relationTo: 'reviews',
      access: { update: computedOnlyFieldAccess },
    },
    {
      name: 'reporter',
      type: 'relationship',
      relationTo: 'patients',
      access: { update: computedOnlyFieldAccess },
    },
    {
      name: 'reason',
      type: 'textarea',
      required: true,
      maxLength: 2000,
      access: { update: computedOnlyFieldAccess },
    },
    {
      name: 'status',
      type: 'select',
      options: ['pending', 'reviewed'],
      defaultValue: 'pending',
      required: true,
      index: true,
    },
  ],
}
