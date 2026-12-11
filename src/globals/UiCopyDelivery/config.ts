import { APIError, type GlobalConfig, type PayloadRequest } from 'payload'

import { runtimePilotEnabled } from './preview'

const initialization = Symbol('uiCopyDelivery.initializePreview')
const replacement = Symbol('uiCopyDelivery.replacePreview')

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
        if (!runtimePilotEnabled()) throw new APIError('Website Copy delivery is unavailable.', 403)
        if (context.uiCopyInitialization === initialization) {
          if (originalDoc?.id != null) throw new APIError('Website Copy is already active.', 409)
        } else if (context.uiCopyReplacement === replacement) {
          if (originalDoc?.id == null || originalDoc.activeCommit !== context.uiCopyExpectedActive) {
            throw new APIError('The active Website Copy revision changed.', 409)
          }
        } else {
          throw new APIError('Only the authorized workflow can change Website Copy delivery.', 403)
        }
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

export async function initializeDelivery(req: PayloadRequest, activeCommit: string) {
  try {
    return await req.payload.updateGlobal({
      slug: 'uiCopyDelivery',
      req,
      overrideAccess: true,
      context: { uiCopyInitialization: initialization },
      data: { activeCommit, rollbackCommits: [] },
    })
  } finally {
    delete req.context.uiCopyInitialization
  }
}

export async function replaceDelivery(
  req: PayloadRequest,
  expectedActive: string,
  state: { activeCommit: string; rollbackCommits: string[] },
) {
  try {
    return await req.payload.updateGlobal({
      slug: 'uiCopyDelivery',
      req,
      overrideAccess: true,
      context: { uiCopyReplacement: replacement, uiCopyExpectedActive: expectedActive },
      data: state,
    })
  } finally {
    delete req.context.uiCopyReplacement
    delete req.context.uiCopyExpectedActive
  }
}
