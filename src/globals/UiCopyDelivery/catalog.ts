import { GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3'
import type { UiCopyLocale } from '@/i18n/requestLocale'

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
  const url = URL.parse(endpoint)
  const testLoopback =
    process.env.NODE_ENV === 'test' &&
    url?.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!url || (url.protocol !== 'https:' && !testLoopback) || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid runtime Product UI Copy storage endpoint')
  }
  return { bucket, endpoint: url.href, region, accessKeyId, secretAccessKey }
}

export function catalogSource() {
  const { bucket, endpoint } = catalogStore()
  return { bucket, endpoint }
}

function catalogClient(store: CatalogStore) {
  return new S3Client({
    endpoint: store.endpoint,
    region: store.region,
    credentials: { accessKeyId: store.accessKeyId, secretAccessKey: store.secretAccessKey },
    forcePathStyle: true,
  })
}

function objectKey(commit: string, locale: UiCopyLocale) {
  return `catalogs/${commit}/${locale}.json`
}

async function readBytes(client: S3Client, bucket: string, key: string) {
  const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  if (!Body) throw new Error('Missing object body')
  return Buffer.from(await Body.transformToByteArray())
}

export async function readApprovedCatalog(commit: string, locale: UiCopyLocale): Promise<unknown> {
  const store = catalogStore()
  const client = catalogClient(store)
  try {
    const bytes = await readBytes(client, store.bucket, objectKey(commit, locale))
    return JSON.parse(bytes.toString()) as unknown
  } catch {
    throw new Error('Could not read runtime Product UI Copy')
  } finally {
    client.destroy()
  }
}

export async function storeApprovedCatalog(
  commit: string,
  files: Record<UiCopyLocale, string>,
): Promise<'stored' | 'conflict'> {
  const store = catalogStore()
  const client = catalogClient(store)
  try {
    for (const locale of ['de', 'en'] as const) {
      const Key = objectKey(commit, locale)
      const bytes = Buffer.from(files[locale])
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: store.bucket,
            Key,
            Body: bytes,
            ContentType: 'application/json',
            IfNoneMatch: '*',
          }),
        )
      } catch (error) {
        // A retry can reuse a previous partial upload only if the stored bytes match the approved file.
        if (!(error instanceof S3ServiceException && error.$metadata.httpStatusCode === 412)) throw error
      }
      if (!(await readBytes(client, store.bucket, Key)).equals(bytes)) return 'conflict'
    }
    return 'stored'
  } finally {
    client.destroy()
  }
}
