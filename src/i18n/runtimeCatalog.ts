import type { AbstractIntlMessages } from 'next-intl'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import { activeUiCopyCommit, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { resolvePersonalCopyCatalog } from '@/features/uiCopy/author/preview'
import { teamCopyReviewIdentity, TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { resolveTeamCopyCatalog } from '@/features/uiCopy/review/preview'
import { catalogSource, readApprovedCatalog, readDraftCatalog } from '@/globals/UiCopyDelivery/catalog'
import { FRONTEND_PATH_HEADER, RECOVERY_REQUEST_PATH, type UiCopyLocale } from '@/i18n/requestLocale'
import { buildSurfaceTag } from '@/utilities/cachePolicy'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isMessages(value: unknown): value is AbstractIntlMessages {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string' || isMessages(item))
}

const activeCommit = cache(async () => {
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
  return activeUiCopyCommit(await getPayload({ config }))
})

function requireCatalog(messages: unknown): AbstractIntlMessages {
  if (!isMessages(messages)) throw new Error('Invalid prepared Product UI Copy catalog')
  const auth = messages.auth
  const recovery = isRecord(auth) ? auth.passwordRecovery : undefined
  const request = isRecord(recovery) ? recovery.request : undefined
  if (!isRecord(request) || typeof request.submit !== 'string' || !request.submit.trim()) {
    throw new Error('Invalid prepared Product UI Copy catalog')
  }
  return messages
}

export const personalRuntimeMessages = cache(async (identity: string, locale: UiCopyLocale) => {
  const personal = await resolvePersonalCopyCatalog(identity)
  if (personal.status !== 'base' && personal.status !== 'draft') return null
  try {
    const messages =
      personal.status === 'draft'
        ? await readDraftCatalog(personal.id, personal.commit, locale)
        : await readApprovedCatalog(personal.commit, locale)
    return requireCatalog(messages)
  } catch {
    return null
  }
})

export const teamRuntimeMessages = cache(async (identity: string, locale: UiCopyLocale) => {
  const review = teamCopyReviewIdentity(identity)
  if (!review || (await resolveTeamCopyCatalog(identity)) !== 'authorized') return null
  try {
    return requireCatalog(await readApprovedCatalog(review.commit, locale))
  } catch {
    return null
  }
})

const readCatalog = unstable_cache(
  // Include only the source identity in the cache key. The storage adapter owns credentials.
  async (
    commit: string,
    locale: UiCopyLocale,
    _source: ReturnType<typeof catalogSource>,
  ): Promise<AbstractIntlMessages> => requireCatalog(await readApprovedCatalog(commit, locale)),
  ['approved-product-ui-copy-v1'],
  { revalidate: false, tags: [buildSurfaceTag('product-ui-copy-catalog')] },
)

export async function pilotRuntimeMessages(
  requestHeaders: Headers,
  locale: UiCopyLocale,
): Promise<AbstractIntlMessages | null> {
  const personalDraft = requestHeaders.get(PERSONAL_COPY_PREVIEW_HEADER)
  if (personalDraft) return personalRuntimeMessages(personalDraft, locale)
  const review = requestHeaders.get(TEAM_COPY_REVIEW_HEADER)
  if (review) return teamRuntimeMessages(review, locale)
  if (!runtimePilotEnabled() || requestHeaders.get(FRONTEND_PATH_HEADER) !== RECOVERY_REQUEST_PATH) {
    return null
  }
  const commit = await activeCommit()
  if (commit === null) return null
  return readCatalog(commit, locale, catalogSource())
}
