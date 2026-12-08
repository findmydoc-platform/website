import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import type { AbstractIntlMessages } from 'next-intl'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import { isPreviewRuntime } from '@/features/runtimePolicy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { buildSurfaceTag } from '@/utilities/cachePolicy'

const PILOT_PATH = '/auth/password/reset'
const COMMIT_PATTERN = /^[a-f0-9]{40}$/

type CatalogStore = {
  bucket: string
  endpoint: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

function catalogStore(): CatalogStore {
  const bucket = process.env.UI_COPY_S3_BUCKET
  const endpoint = process.env.UI_COPY_S3_ENDPOINT
  const region = process.env.UI_COPY_S3_REGION
  const accessKeyId = process.env.UI_COPY_S3_ACCESS_KEY_ID
  const secretAccessKey = process.env.UI_COPY_S3_SECRET_ACCESS_KEY
  if (!bucket || !endpoint || !region || !accessKeyId || !secretAccessKey) {
    throw new Error('Runtime Product UI Copy storage configuration is incomplete')
  }
  return { bucket, endpoint, region, accessKeyId, secretAccessKey }
}

async function readObject(key: string): Promise<unknown> {
  const store = catalogStore()
  const client = new S3Client({
    endpoint: store.endpoint,
    region: store.region,
    credentials: { accessKeyId: store.accessKeyId, secretAccessKey: store.secretAccessKey },
    forcePathStyle: true,
  })
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: store.bucket, Key: key }))
    if (!response.Body) throw new Error('Missing object body')
    return JSON.parse(await response.Body.transformToString()) as unknown
  } catch {
    throw new Error('Could not read runtime Product UI Copy')
  } finally {
    client.destroy()
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isMessages(value: unknown): value is AbstractIntlMessages {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string' || isMessages(item))
}

const activeCommit = cache(async (): Promise<string> => {
  const reference = await readObject('active.json')
  if (!isRecord(reference) || typeof reference.commit !== 'string' || !COMMIT_PATTERN.test(reference.commit)) {
    throw new Error('Invalid active Product UI Copy reference')
  }
  return reference.commit
})

const readCatalog = unstable_cache(
  async (commit: string, locale: UiCopyLocale, bucket: string, endpoint: string): Promise<AbstractIntlMessages> => {
    // Bucket and endpoint are part of the cache key; credentials remain server-only.
    void bucket
    void endpoint
    const messages = await readObject(`catalogs/${commit}/${locale}.json`)
    if (!isMessages(messages)) throw new Error('Invalid prepared Product UI Copy catalog')
    const auth = messages.auth
    const recovery = isRecord(auth) ? auth.passwordRecovery : undefined
    const request = isRecord(recovery) ? recovery.request : undefined
    if (!isRecord(request) || typeof request.submit !== 'string' || !request.submit.trim()) {
      throw new Error('Invalid prepared Product UI Copy catalog')
    }
    return messages
  },
  ['runtime-product-ui-copy'],
  { revalidate: false, tags: [buildSurfaceTag('product-ui-copy-catalog')] },
)

export function runtimePilotEnabled(): boolean {
  return process.env.UI_COPY_RUNTIME_PREVIEW === 'true' && isPreviewRuntime()
}

export async function pilotRuntimeMessages(
  requestHeaders: Headers,
  locale: UiCopyLocale,
): Promise<AbstractIntlMessages | null> {
  if (!runtimePilotEnabled() || requestHeaders.get('x-findmydoc-frontend-path') !== PILOT_PATH) {
    return null
  }
  const commit = await activeCommit()
  const store = catalogStore()
  return readCatalog(commit, locale, store.bucket, store.endpoint)
}
