import type { GlobalAfterChangeHook } from 'payload'

import { executeGlobalChangeRevalidation } from '@/hooks/cacheRevalidationAdapters'

export const revalidateAiImageDisclosureSettings: GlobalAfterChangeHook = ({ doc, req: { payload, context } }) => {
  if (!context.disableRevalidate) {
    executeGlobalChangeRevalidation({ global: 'aiImageDisclosureSettings', logger: payload.logger })
  }

  return doc
}
