import { createClient, StorageApiError, type SupabaseClient } from '@supabase/supabase-js'
import type { UiCopyLocale } from '@/i18n/requestLocale'

type CatalogBucket = ReturnType<SupabaseClient['storage']['from']>

function catalogStore() {
  const bucket = process.env.S3_BUCKET?.trim()
  const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!bucket || !endpoint || !serviceRoleKey) {
    throw new Error('Runtime Product UI Copy storage configuration is incomplete')
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(bucket)) {
    throw new Error('Invalid runtime Product UI Copy storage bucket')
  }
  const url = URL.parse(endpoint)
  const testLoopback =
    process.env.NODE_ENV === 'test' &&
    url?.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    !url ||
    (url.protocol !== 'https:' && !testLoopback) ||
    (endpoint !== url.origin && endpoint !== `${url.origin}/`)
  ) {
    throw new Error('Invalid runtime Product UI Copy storage endpoint')
  }
  return { bucket, endpoint: url.origin, serviceRoleKey }
}

export function catalogSource() {
  const { bucket, endpoint } = catalogStore()
  return { bucket, endpoint }
}

function catalogClient() {
  const { bucket, endpoint, serviceRoleKey } = catalogStore()
  const { storage } = createClient(endpoint, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', redirect: 'error' }) },
  })
  return { storage, bucket }
}

function objectKey(commit: string, locale: UiCopyLocale) {
  if (!/^[a-f0-9]{40}$/.test(commit) || (locale !== 'de' && locale !== 'en')) {
    throw new Error('Invalid runtime Product UI Copy object key')
  }
  return `catalogs/${commit}/${locale}.json`
}

async function readBytes(bucket: CatalogBucket, key: string) {
  const { data, error } = await bucket.download(key)
  if (error) throw error
  return Buffer.from(await data.arrayBuffer())
}

export async function readApprovedCatalog(commit: string, locale: UiCopyLocale): Promise<unknown> {
  try {
    const { storage, bucket } = catalogClient()
    const bytes = await readBytes(storage.from(bucket), objectKey(commit, locale))
    return JSON.parse(bytes.toString()) as unknown
  } catch {
    throw new Error('Could not read runtime Product UI Copy')
  }
}

function isDuplicateObject(error: unknown) {
  // Supabase can return HTTP 400 for a storage conflict. Only a duplicate key permits a byte comparison.
  return (
    error instanceof StorageApiError &&
    error.code === 'KeyAlreadyExists' &&
    error.statusCode === '409' &&
    (error.status === 400 || error.status === 409)
  )
}

export async function storeApprovedCatalog(
  commit: string,
  files: Record<UiCopyLocale, string>,
): Promise<'stored' | 'conflict'> {
  const { storage, bucket } = catalogClient()
  const { data, error } = await storage.getBucket(bucket)
  if (error || data?.id !== bucket || data.public !== false) {
    throw new Error('Runtime Product UI Copy requires a private storage bucket')
  }
  const catalogs = storage.from(bucket)
  for (const locale of ['de', 'en'] as const) {
    const key = objectKey(commit, locale)
    const bytes = Buffer.from(files[locale])
    const result = await catalogs.upload(key, bytes, { contentType: 'application/json', upsert: false })
    if (result.error && !isDuplicateObject(result.error)) throw new Error('Could not store runtime Product UI Copy')
    if (!(await readBytes(catalogs, key)).equals(bytes)) return 'conflict'
  }
  return 'stored'
}
