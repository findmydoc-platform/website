import { APIError, type GlobalConfig } from 'payload'

const initialization = Symbol('uiCopyDelivery.initializePreview')

export const UiCopyDelivery: GlobalConfig = {
  slug: 'uiCopyDelivery',
  admin: { hidden: true, description: 'Active and previous approved Website Copy revisions.' },
  access: { read: () => false, update: () => false },
  endpoints: false,
  graphQL: false,
  lockDocuments: false,
  hooks: {
    beforeChange: [
      ({ context, originalDoc, data }) => {
        if (context.uiCopyInitialization !== initialization) {
          throw new APIError('Only the authorized workflow can initialize Website Copy.', 403)
        }
        if (originalDoc?.id != null) throw new APIError('Website Copy is already active.', 409)
        return { ...data, singleton: 'website' }
      },
    ],
  },
  fields: [
    // Payload inserts on the first update. A constant unique value also rejects concurrent first inserts.
    { name: 'singleton', type: 'text', hidden: true, required: true, unique: true },
    { name: 'activeCommit', type: 'text', required: true },
    { name: 'rollbackCommits', type: 'text', hasMany: true, maxRows: 3, defaultValue: [] },
  ],
}
