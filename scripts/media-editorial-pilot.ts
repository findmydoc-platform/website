import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { request, type APIRequestContext } from '@playwright/test'
import { JSDOM } from 'jsdom'
import sharp from 'sharp'
import { z } from 'zod'

import { resolveS3StorageConfig } from '../src/plugins/storageConfig'
import { buildRichText } from '../tests/fixtures/richText'
import {
  captureEditorialMediaBaseline,
  editorialFileDigest,
  reconcileEditorialMedia,
  type EditorialMediaBaseline,
  type EditorialMediaReference,
} from './media-editorial-reconciliation'

const preview = 'https://preview.findmydoc.eu'
const collection = '/api/platformContentMedia'
const locale = 'de'
const fixturePrefix = 'editorial-migration-pilot'
const reconciliationSchema = z.object({
  imageId: z.number().int().positive(),
  locale: z.literal(locale),
  postSlug: z.string().regex(/^editorial-migration-pilot-[a-f0-9-]+$/),
  files: z.array(z.object({ name: z.string(), url: z.string(), key: z.string(), sha256: z.hash('sha256') })).min(2),
})
const idSchema = z.number().int().positive()
const wrappedDocument = z.object({ doc: z.object({ id: idSchema }) })
const staffSession = z.object({ user: z.object({ id: idSchema, collection: z.literal('platformStaff') }) })
const firstDocument = z.object({ docs: z.tuple([z.object({ id: idSchema })]).rest(z.object({ id: idSchema })) })

class PilotFailure extends Error {}

function assertPilot(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new PilotFailure(reason)
}

function requiredEnvironment(name: string) {
  const value = process.env[name]
  assertPilot(value, `missing-environment-${name}`)
  return value
}

const readJson = async (client: APIRequestContext, route: string) => {
  const response = await client.get(route)
  assertPilot(response.ok(), `metadata-http-${response.status()}`)
  return response.json()
}

function syntheticImage(colour: string) {
  return sharp({ create: { width: 1600, height: 900, channels: 3, background: colour } })
    .png()
    .toBuffer()
}

async function cmsUpload(cms: APIRequestContext, name: string, alt: string, buffer: Buffer, imageId?: number) {
  const options = { multipart: { _payload: JSON.stringify({ alt }), file: { name, mimeType: 'image/png', buffer } } }
  const response = imageId ? await cms.patch(`${collection}/${imageId}`, options) : await cms.post(collection, options)
  assertPilot(response.ok(), `cms-upload-http-${response.status()}`)
  return wrappedDocument.parse(await response.json()).doc.id
}

async function mcpUpload(client: APIRequestContext, name: string, alt: string, bytes: Buffer) {
  const token = requiredEnvironment('MEDIA_PILOT_MCP_TOKEN')
  const response = await client.post('/api/mcp', {
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json, text/event-stream',
    },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'uploadEditorialImage',
        arguments: { name, alt, mimeType: 'image/png', base64: bytes.toString('base64') },
      },
    },
  })
  assertPilot(response.ok(), `mcp-upload-http-${response.status()}`)
  const body = await response.text()
  const event = body.split('\n').find((line) => line.startsWith('data:'))
  const result = z
    .object({
      result: z.object({ isError: z.boolean().optional(), content: z.tuple([z.object({ text: z.string() })]) }),
    })
    .parse(JSON.parse(event ? event.slice(5) : body)).result
  assertPilot(!result.isError, 'mcp-upload-failed')
  return z.object({ id: idSchema }).parse(JSON.parse(result.content[0].text)).id
}

async function readFixtureRelations(cms: APIRequestContext) {
  const response = await cms.get('/api/platformStaff/me?depth=0')
  assertPilot(response.status() === 200, `platform-staff-session-http-${response.status()}`)
  const session = staffSession.safeParse(await response.json().catch(() => null))
  assertPilot(session.success, 'invalid-platform-staff-session')

  const categories = firstDocument.parse(await readJson(cms, '/api/categories?limit=1&depth=0'))
  return { authorId: session.data.user.id, categoryId: categories.docs[0].id }
}

async function publishFixture(
  cms: APIRequestContext,
  postSlug: string,
  imageId: number,
  { authorId, categoryId }: Awaited<ReturnType<typeof readFixtureRelations>>,
) {
  const response = await cms.post(`/api/posts?locale=${locale}&draft=false`, {
    data: {
      _status: 'published',
      slug: postSlug,
      title: 'Editorial image migration preview fixture',
      excerpt: 'Synthetic image and publication verification.',
      content: buildRichText('Synthetic editorial image migration preview fixture.'),
      heroImage: imageId,
      meta: { image: imageId },
      authors: [authorId],
      categories: [categoryId],
    },
  })
  assertPilot(response.ok(), `cms-publish-http-${response.status()}`)
}

async function assertRendered(
  client: APIRequestContext,
  baseline: EditorialMediaBaseline,
  expectedRgb: readonly number[],
) {
  const filePaths = new Set(baseline.files.map(({ url }) => new URL(url, preview).pathname))
  for (let attempt = 0; attempt < 12; attempt++) {
    const response = await client.get(`/posts/${baseline.postSlug}`)
    if (response.ok()) {
      const { window } = new JSDOM(await response.text())
      const src = window.document.querySelector(`article img[alt="${baseline.postSlug}"]`)?.getAttribute('src')
      window.close()
      if (src) {
        const image = new URL(src, preview)
        const source = new URL(image.searchParams.get('url') ?? image.pathname, preview)
        if (image.origin === preview && source.origin === preview && filePaths.has(source.pathname)) {
          const imageResponse = await client.get(image.href)
          if (imageResponse.ok()) {
            const pixel = await sharp(await imageResponse.body())
              .resize(1, 1)
              .removeAlpha()
              .raw()
              .toBuffer()
            if (
              pixel.length === expectedRgb.length &&
              expectedRgb.every((value, i) => Math.abs(value - (pixel[i] ?? -255)) < 4)
            )
              return
          }
        }
      }
    }
    await setTimeout(2500)
  }
  throw new PilotFailure('published-post-image-not-rendered')
}

async function readPreviousResult(file: string) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'))
    const saved = z.object({ current: reconciliationSchema }).safeParse(data)
    assertPilot(saved.success, 'previous-verification-incomplete')
    return saved.data.current
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
}

export async function runEditorialPilot(command: 'prepare' | 'verify', file: string) {
  const { bucket, clientConfig } = resolveS3StorageConfig({ ...process.env, VERCEL_ENV: 'preview' })
  assertPilot(new URL(clientConfig.endpoint).protocol === 'https:', 'invalid-preview-storage-endpoint')
  const client = new S3Client(clientConfig)
  const bypass = process.env.MEDIA_PILOT_VERCEL_BYPASS
  const options = {
    baseURL: preview,
    extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass } : undefined,
    maxRedirects: 0,
    timeout: 15_000,
  }
  const anonymous = await request.newContext(options)
  const cms = await request.newContext({ ...options, storageState: requiredEnvironment('MEDIA_PILOT_ADMIN_STATE') })
  const ownedMedia = new Map<number, string>()
  const reads: Parameters<typeof captureEditorialMediaBaseline>[1] = {
    readMedia: async (id) => {
      const doc = await readJson(anonymous, `${collection}/${id}?depth=0`)
      assertPilot(ownedMedia.get(id) && doc.alt === ownedMedia.get(id), 'unexpected-synthetic-image-owner')
      return doc
    },
    readPublishedPost: async (slug, useLocale) => {
      const query = new URLSearchParams({ locale: useLocale, depth: '0', limit: '1', 'where[slug][equals]': slug })
      const data = await readJson(anonymous, `/api/posts?${query}`)
      return z.object({ docs: z.tuple([z.object({ heroImage: idSchema })]) }).parse(data).docs[0]
    },
    readFile: async (route) => {
      const response = await anonymous.get(route)
      assertPilot(response.ok(), `public-file-http-${response.status()}`)
      assertPilot(response.headers()['content-type']?.startsWith('image/png'), 'public-file-not-png')
      return response.body()
    },
    readObject: async (key) => {
      const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      assertPilot(response.Body, 'empty-storage-object')
      return response.Body.transformToByteArray()
    },
  }

  const capture = async (reference: EditorialMediaReference, original: Buffer) => {
    ownedMedia.set(reference.imageId, reference.postSlug)
    const baseline = await captureEditorialMediaBaseline(reference, reads)
    assertPilot(baseline.files.length > 1, 'missing-generated-files')
    assertPilot(baseline.files[0]?.sha256 === editorialFileDigest(original), 'original-differs-from-upload')
    return baseline
  }
  const verifyRecords = async (legacy: EditorialMediaBaseline, current: EditorialMediaBaseline) => {
    ownedMedia.set(current.imageId, current.postSlug)
    const verify = async () => {
      const pair = await Promise.all([reconcileEditorialMedia(legacy, reads), reconcileEditorialMedia(current, reads)])
      for (const result of pair) assertPilot(result.ok, result.ok ? '' : result.reason)
      return pair
    }
    const records = await verify()
    assertPilot(JSON.stringify(records) === JSON.stringify(await verify()), 'reconciliation-changed-on-repeat')
    return { result: 'editorial-pilot-verified', records, checks: 2, allSameNameFilesChanged: true }
  }
  try {
    const postSlug = `${fixturePrefix}-${randomUUID()}`
    const name = `${postSlug}.png`
    const original = await syntheticImage('#b82727')

    if (command === 'prepare') {
      const relations = await readFixtureRelations(cms)
      // Reserve the artifact before writing fixtures so reruns cannot overwrite an existing baseline.
      await writeFile(file, JSON.stringify({ postSlug, status: 'started' }), { flag: 'wx', mode: 0o600 })
      const imageId = await cmsUpload(cms, name, postSlug, original)
      await publishFixture(cms, postSlug, imageId, relations)
      const baseline = await capture({ imageId, postSlug, locale }, original)
      await assertRendered(anonymous, baseline, [184, 39, 39])
      await writeFile(file, JSON.stringify(baseline), { mode: 0o600 })
      return { result: 'legacy-baseline-captured', originals: 1, variants: baseline.files.length - 1 }
    }

    const legacy = reconciliationSchema.parse(JSON.parse(await readFile(file, 'utf8')))
    ownedMedia.set(legacy.imageId, legacy.postSlug)
    await assertRendered(anonymous, legacy, [184, 39, 39])
    const legacyCheck = await reconcileEditorialMedia(legacy, reads)
    assertPilot(legacyCheck.ok, legacyCheck.ok ? '' : legacyCheck.reason)

    const resultFile = `${file}.verify.json`
    const previous = await readPreviousResult(resultFile)
    if (previous) {
      await assertRendered(anonymous, previous, [39, 98, 184])
      return await verifyRecords(legacy, previous)
    }
    const relations = await readFixtureRelations(cms)
    await writeFile(resultFile, JSON.stringify({ postSlug, status: 'started' }), { flag: 'wx', mode: 0o600 })
    const imageId = await mcpUpload(anonymous, name, postSlug, original)
    await publishFixture(cms, postSlug, imageId, relations)
    const reference = { imageId, postSlug, locale }
    const before = await capture(reference, original)
    await assertRendered(anonymous, before, [184, 39, 39])

    const replacement = await syntheticImage('#2762b8')
    assertPilot(
      (await cmsUpload(cms, name, postSlug, replacement, imageId)) === imageId,
      'replacement-changed-image-id',
    )
    const after = await capture(reference, replacement)
    const oldFiles = new Map(before.files.map((entry) => [entry.name, entry.sha256]))
    assertPilot(
      after.files.length === before.files.length &&
        after.files.every(({ name: size, sha256 }) => oldFiles.has(size) && oldFiles.get(size) !== sha256),
      'same-name-replacement-left-original-or-variant-stale',
    )
    await assertRendered(anonymous, after, [39, 98, 184])

    const summary = await verifyRecords(legacy, after)
    await writeFile(resultFile, JSON.stringify({ current: after, summary }), { mode: 0o600 })
    return summary
  } finally {
    await Promise.all([anonymous.dispose(), cms.dispose()])
    client.destroy()
  }
}

if (import.meta.main) {
  const [command, baselineFile] = process.argv.slice(2)
  try {
    assertPilot(
      (command === 'prepare' || command === 'verify') && baselineFile,
      'usage-prepare-or-verify-baseline-file',
    )
    process.stdout.write(`${JSON.stringify(await runEditorialPilot(command, baselineFile))}\n`)
  } catch (error) {
    const reason = error instanceof PilotFailure ? error.message : 'unexpected-pilot-error'
    process.stderr.write(`${JSON.stringify({ result: 'editorial-pilot-incomplete', reason })}\n`)
    process.exitCode = 1
  }
}
