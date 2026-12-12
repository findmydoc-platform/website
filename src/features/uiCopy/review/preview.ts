import { APIError, createLocalReq } from 'payload'
import { cache } from 'react'
import { headers } from 'next/headers'

import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { expiredCopyArtifact } from '@/features/uiCopy/delivery/retention'
import { readCopyReview } from './receipts'
import { teamCopyReviewIdentity, TEAM_COPY_REVIEW_HEADER } from './contract'

export const resolveTeamCopyCatalog = cache(async (identity: string) => {
  const match = teamCopyReviewIdentity(identity)
  if (!match || !runtimePilotEnabled()) return 'denied' as const
  try {
    const requestHeaders = await headers()
    if (requestHeaders.get(TEAM_COPY_REVIEW_HEADER) !== identity) return 'denied' as const
    const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: requestHeaders })
    if (!user || user.collection !== 'platformStaff') return 'denied' as const
    const req = await createLocalReq({ req: { headers: requestHeaders }, user }, payload)
    await requireCurrentPlatformStaff(req, { allowedRoles: ['admin', 'content-manager'] })
    const review = await readCopyReview(req, match.draft, match.commit)
    if (review?.commit !== match.commit) return 'unavailable' as const
    if (await expiredCopyArtifact(req, { commit: match.commit })) return 'expired' as const
    return 'authorized' as const
  } catch (error) {
    return error instanceof APIError && error.status === 403 ? ('denied' as const) : ('unavailable' as const)
  }
})
