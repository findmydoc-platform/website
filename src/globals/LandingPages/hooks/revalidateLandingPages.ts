import type { GlobalAfterChangeHook } from 'payload'

import { executeGlobalChangeRevalidation } from '@/hooks/cacheRevalidationAdapters'
import type { CoreGlobalRevalidationSlug } from '@/utilities/cacheRevalidation/types'

export const createLandingRevalidationHook =
  (global: CoreGlobalRevalidationSlug): GlobalAfterChangeHook =>
  ({ doc, req: { payload, context } }) => {
    if (!context.disableRevalidate) {
      executeGlobalChangeRevalidation({ global, logger: payload.logger })
    }

    return doc
  }
