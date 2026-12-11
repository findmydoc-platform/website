import type { AbstractIntlMessages } from 'next-intl'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import { activeUiCopyCommit, runtimeCopyEnabled, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { resolvePersonalCopyCatalog } from '@/features/uiCopy/author/preview'
import { teamCopyReviewIdentity, TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { resolveTeamCopyCatalog } from '@/features/uiCopy/review/preview'
import { catalogSource, readApprovedCatalog, readDraftCatalog } from '@/globals/UiCopyDelivery/catalog'
import { FRONTEND_PATH_HEADER, usesRuntimeCopy, type UiCopyLocale } from '@/i18n/requestLocale'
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

async function readPreviewCatalogs(read: (locale: UiCopyLocale) => Promise<unknown>) {
  try {
    const [de, en] = await Promise.all([read('de').then(requireCatalog), read('en').then(requireCatalog)])
    return { de, en }
  } catch {
    return null
  }
}

const personalRuntimeCatalogs = cache(async (identity: string) => {
  const personal = await resolvePersonalCopyCatalog(identity)
  if (personal.status !== 'base' && personal.status !== 'draft') return null
  return readPreviewCatalogs((locale) =>
    personal.status === 'draft'
      ? readDraftCatalog(personal.id, personal.commit, locale)
      : personal.draft
        ? readDraftCatalog(personal.draft, personal.commit, locale)
        : readApprovedCatalog(personal.commit, locale),
  )
})

const teamRuntimeCatalogs = cache(async (identity: string) => {
  const review = teamCopyReviewIdentity(identity)
  if (!review || (await resolveTeamCopyCatalog(identity)) !== 'authorized') return null
  return readPreviewCatalogs((locale) => readApprovedCatalog(review.commit, locale))
})

export async function personalRuntimeMessages(identity: string, locale: UiCopyLocale) {
  return (await personalRuntimeCatalogs(identity))?.[locale] ?? null
}

export async function teamRuntimeMessages(identity: string, locale: UiCopyLocale) {
  return (await teamRuntimeCatalogs(identity))?.[locale] ?? null
}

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

export async function runtimeMessages(
  requestHeaders: Headers,
  locale: UiCopyLocale,
): Promise<AbstractIntlMessages | null> {
  const personalDraft = requestHeaders.get(PERSONAL_COPY_PREVIEW_HEADER)
  if (personalDraft) return runtimePilotEnabled() ? personalRuntimeMessages(personalDraft, locale) : null
  const review = requestHeaders.get(TEAM_COPY_REVIEW_HEADER)
  if (review) return runtimePilotEnabled() ? teamRuntimeMessages(review, locale) : null
  const path = requestHeaders.get(FRONTEND_PATH_HEADER)
  if (!runtimeCopyEnabled() || !path || !usesRuntimeCopy(path)) {
    return null
  }
  const commit = await activeCommit()
  if (commit === null) return null
  return readCatalog(commit, locale, catalogSource())
}
