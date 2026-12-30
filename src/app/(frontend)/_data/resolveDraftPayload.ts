import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { draftMode, headers } from 'next/headers'
import { cache } from 'react'

import { isTemporaryLandingModeRequest } from '@/features/temporaryLandingMode'

export const resolveDraftPayload = cache(async () => {
  if (!(await draftMode()).isEnabled) return null
  const requestHeaders = await headers()
  if (isTemporaryLandingModeRequest(requestHeaders)) return null

  const payload = await getPayload({ config: configPromise })
  const session = await payload.auth({ headers: requestHeaders }).catch(() => null)
  return session?.user?.collection === 'platformStaff' ? payload : null
})
