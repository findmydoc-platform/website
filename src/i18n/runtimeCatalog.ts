import type { AbstractIntlMessages } from 'next-intl'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import { activeUiCopyCommit, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { catalogStore, readApprovedCatalog } from '@/globals/UiCopyDelivery/catalog'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { buildSurfaceTag } from '@/utilities/cachePolicy'

const PILOT_PATH = '/auth/password/reset'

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

const readCatalog = unstable_cache(
  async (commit: string, locale: UiCopyLocale, bucket: string, endpoint: string): Promise<AbstractIntlMessages> => {
    // Bucket and endpoint are part of the cache key; credentials remain server-only.
    void bucket
    void endpoint
    const messages = await readApprovedCatalog(commit, locale)
    if (!isMessages(messages)) throw new Error('Invalid prepared Product UI Copy catalog')
    const auth = messages.auth
    const recovery = isRecord(auth) ? auth.passwordRecovery : undefined
    const request = isRecord(recovery) ? recovery.request : undefined
    if (!isRecord(request) || typeof request.submit !== 'string' || !request.submit.trim()) {
      throw new Error('Invalid prepared Product UI Copy catalog')
    }
    return messages
  },
  ['approved-product-ui-copy-v1'],
  { revalidate: false, tags: [buildSurfaceTag('product-ui-copy-catalog')] },
)

export async function pilotRuntimeMessages(
  requestHeaders: Headers,
  locale: UiCopyLocale,
): Promise<AbstractIntlMessages | null> {
  if (!runtimePilotEnabled() || requestHeaders.get('x-findmydoc-frontend-path') !== PILOT_PATH) {
    return null
  }
  const commit = await activeCommit()
  if (commit === null) return null
  const store = catalogStore()
  return readCatalog(commit, locale, store.bucket, store.endpoint)
}
