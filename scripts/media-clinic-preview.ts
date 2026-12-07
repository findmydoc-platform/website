// Run after the editorial pilot, against approved synthetic clinics on the shared Preview candidate.
// node --import tsx scripts/media-clinic-preview.ts prepare <receipt> | verify <receipt> [<receipt>]
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { request, type APIRequestContext, type APIResponse } from '@playwright/test'
import { JSDOM } from 'jsdom'
import sharp from 'sharp'
import { z } from 'zod'

import { resolveS3StorageConfig } from '../src/plugins/storageConfig'
import {
  captureClinicImage,
  clinicImageDigest,
  clinicImageId,
  clinicImageMetadata,
  verifiedClinicImage,
} from './media-clinic-reconciliation'

const website = 'https://preview.findmydoc.eu'
const dashboard = 'https://clinics.preview.findmydoc.eu'
const syntheticSlug = z.string().regex(/^media-migration-clinic-[a-f0-9]{12}$/u)
const clinicDocument = z.object({
  id: clinicImageId,
  slug: syntheticSlug,
  status: z.literal('approved'),
  profileGallery: z.array(clinicImageId).nullish(),
  thumbnail: clinicImageId.nullish(),
})
const doctorDocument = z.object({
  id: clinicImageId,
  clinic: clinicImageId,
  active: z.literal(true),
  profileImage: clinicImageId.nullish(),
})
const mediaItem = z.object({
  id: z.coerce.number().pipe(clinicImageId),
  status: z.enum(['draft', 'published']),
  url: z.string(),
  thumbnailUrl: z.string().optional(),
})
const galleryDocument = z.object({ items: z.array(mediaItem), revision: z.number().int().nonnegative() })
const fixtureSchema = z.object({ slug: syntheticSlug, clinicId: clinicImageId, doctorId: clinicImageId })
const receiptSchema = fixtureSchema.extend({
  primary: clinicImageId,
  secondary: clinicImageId,
  draft: clinicImageId,
  portrait: clinicImageId,
  images: z.tuple([verifiedClinicImage, verifiedClinicImage, verifiedClinicImage, verifiedClinicImage]),
})
type Fixture = z.infer<typeof fixtureSchema>
type ReceiptRefs = Pick<z.infer<typeof receiptSchema>, 'primary' | 'secondary' | 'draft' | 'portrait'>
type VerifiedImage = z.infer<typeof verifiedClinicImage>

class PreviewFailure extends Error {}

function check(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new PreviewFailure(detail)
}

function required(name: string) {
  const value = process.env[name]?.trim()
  check(value, `missing-${name}`)
  return value
}

function expectStatus(response: APIResponse, operation: string, ...allowed: number[]) {
  check(allowed.includes(response.status()), `${operation}-http-${response.status()}`)
}

function checkPrivate(response: APIResponse) {
  const directives = response
    .headers()
    ['cache-control']?.toLowerCase()
    .split(',')
    .map((part) => part.trim())
  check(directives?.includes('private') && directives.includes('no-store'), 'expected-private-response')
}

function client(origin: string, storageState?: string) {
  const bypass = process.env.MEDIA_PILOT_VERCEL_BYPASS
  return request.newContext({
    baseURL: origin,
    storageState,
    maxRedirects: 0,
    timeout: 15_000,
    extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass } : undefined,
  })
}

async function mutationHeaders(actor: APIRequestContext) {
  const { cookies } = await actor.storageState()
  const csrf = cookies.find(
    ({ name, domain }) => name === 'clinic_dashboard_csrf' && domain === new URL(dashboard).hostname,
  )
  check(csrf, 'missing-dashboard-csrf-cookie')
  return { origin: dashboard, 'x-csrf-token': csrf.value }
}

const galleryPath = (clinicId: number) => `/api/dashboard/clinics/${clinicId}/gallery`
const doctorImagePath = (fixture: Fixture) =>
  `/api/dashboard/clinics/${fixture.clinicId}/doctors/${fixture.doctorId}/image`
const testAlt = (fixture: Fixture, name: string) => `${fixture.slug}-${name}`

async function readJson(context: APIRequestContext, route: string) {
  const response = await context.get(route)
  expectStatus(response, 'read-fixture', 200)
  return response.json()
}

async function readGallery(actor: APIRequestContext, clinicId: number) {
  const response = await actor.get(galleryPath(clinicId))
  expectStatus(response, 'gallery-read', 200)
  checkPrivate(response)
  return galleryDocument.parse(await response.json())
}

// Validate the encrypted link before passing it to a client with session cookies.
function dashboardImageRoute(route: string | undefined, clinicId: number) {
  check(route, 'missing-dashboard-image-link')
  const url = new URL(route, dashboard)
  check(
    url.origin === dashboard &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.pathname === `${galleryPath(clinicId)}/image` &&
      url.searchParams.size === 1 &&
      url.searchParams.get('token'),
    'invalid-dashboard-image-link',
  )
  return `${url.pathname}${url.search}`
}

async function fetchImage(actor: APIRequestContext, route: string, privateResponse = false) {
  const response = await actor.get(route)
  expectStatus(response, 'image-read', 200)
  if (privateResponse) checkPrivate(response)
  check(response.headers()['content-type']?.startsWith('image/'), 'expected-image-content')
  return response.body()
}

async function renderedImage(anonymous: APIRequestContext, fixture: Fixture, image: VerifiedImage) {
  const paths = new Set(image.files.map(({ url }) => new URL(url, website).pathname))
  for (let attempt = 0; attempt < 12; attempt++) {
    const response = await anonymous.get(`/clinics/${fixture.slug}`)
    if (response.ok()) {
      const { window } = new JSDOM(await response.text())
      try {
        for (const element of window.document.querySelectorAll('img[src]')) {
          const src = element.getAttribute('src')
          if (!src) continue
          const rendered = new URL(src, website)
          const source = new URL(rendered.searchParams.get('url') ?? rendered.pathname, website)
          if (rendered.origin === website && source.origin === website && paths.has(source.pathname)) {
            return fetchImage(anonymous, `${rendered.pathname}${rendered.search}`)
          }
        }
      } finally {
        window.close()
      }
    }
    await setTimeout(2000)
  }
  throw new PreviewFailure('published-clinic-image-missing')
}

async function checkColor(bytes: Buffer, expected: readonly number[]) {
  const pixel = await sharp(bytes).resize(1, 1).removeAlpha().raw().toBuffer()
  check(
    pixel.length === expected.length && expected.every((value, i) => Math.abs(value - (pixel[i] ?? -255)) < 4),
    'rendered-image-has-wrong-color',
  )
}

function syntheticUpload(fixture: Fixture, name: string, rgb: readonly [number, number, number]) {
  const [r, g, b] = rgb
  const alt = testAlt(fixture, name)
  return sharp({ create: { width: 1600, height: 900, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer()
    .then((buffer) => ({ alt, file: { name: `${alt}.png`, mimeType: 'image/png', buffer } }))
}

async function run(command: 'prepare' | 'verify', files: string[]) {
  const { bucket, clientConfig } = resolveS3StorageConfig({ ...process.env, VERCEL_ENV: 'preview' })
  const endpoint = new URL(clientConfig.endpoint)
  check(
    endpoint.protocol === 'https:' && endpoint.pathname.replace(/\/$/u, '') === '/storage/v1/s3',
    'invalid-preview-storage',
  )
  const storage = new S3Client(clientConfig)
  const contexts: APIRequestContext[] = []
  const connect = async (origin: string, state?: string) => {
    const context = await client(origin, state)
    contexts.push(context)
    return context
  }
  try {
    const anonymous = await connect(website)
    const admin = await connect(website, required('MEDIA_PILOT_ADMIN_STATE'))

    const readClinic = async (id: number) => clinicDocument.parse(await readJson(admin, `/api/clinics/${id}?depth=0`))
    const readDoctor = async (id: number) => doctorDocument.parse(await readJson(admin, `/api/doctors/${id}?depth=0`))
    const readFixture = async (fixture: Fixture) => {
      const [clinic, doctor] = await Promise.all([readClinic(fixture.clinicId), readDoctor(fixture.doctorId)])
      check(
        clinic.slug === fixture.slug &&
          clinic.id === fixture.clinicId &&
          doctor.id === fixture.doctorId &&
          doctor.clinic === clinic.id,
        'unexpected-clinic-or-doctor',
      )
      return { clinic, doctor }
    }

    const capture = async (fixture: Fixture, collection: 'clinicMedia' | 'doctorMedia', id: number, tag: string) => {
      const image = clinicImageMetadata.parse(await readJson(admin, `/api/${collection}/${id}?depth=0`))
      const alt = testAlt(fixture, tag)
      check(
        image.id === id && image.clinic === fixture.clinicId && image.alt === alt && image.filename?.includes(alt),
        'unexpected-synthetic-image',
      )
      check(collection === 'doctorMedia' ? image.doctor === fixture.doctorId : !image.doctor, 'unexpected-image-owner')
      check(image.createdBy?.relationTo === 'clinicStaff', 'unexpected-image-creator')
      check(
        Object.values(image.sizes ?? {}).every((size) => !size?.filename || size.filename.includes(alt)),
        'unexpected-variant-filename',
      )
      const captured = await captureClinicImage(collection, image, {
        origin: website,
        readFile: (route) => fetchImage(image.status === 'draft' ? admin : anonymous, route),
        readObject: async (key) => {
          const result = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
          check(result.Body, 'empty-storage-object')
          return result.Body.transformToByteArray()
        },
      })
      check(
        captured.files.some(({ name }) => name === 'thumbnail'),
        'missing-thumbnail',
      )
      return captured
    }

    const snapshot = async (fixture: Fixture, refs: ReceiptRefs) => {
      const { clinic, doctor } = await readFixture(fixture)
      const order = [refs.primary, refs.secondary]
      check(
        new Set([refs.primary, refs.secondary, refs.draft]).size === 3 &&
          isDeepStrictEqual(clinic.profileGallery, order) &&
          clinic.thumbnail === refs.primary &&
          doctor.profileImage === refs.portrait,
        'gallery-order-primary-or-doctor-reference-changed',
      )
      const primary = await capture(fixture, 'clinicMedia', refs.primary, 'primary')
      const secondary = await capture(fixture, 'clinicMedia', refs.secondary, 'secondary')
      const draft = await capture(fixture, 'clinicMedia', refs.draft, 'private')
      const portrait = await capture(fixture, 'doctorMedia', refs.portrait, 'doctor')
      check(
        primary.status === 'published' && secondary.status === 'published' && draft.status === 'draft',
        'gallery-publication-changed',
      )
      for (const { url } of draft.files) expectStatus(await anonymous.get(url), 'public-draft-blocked', 403, 404)
      return {
        ...fixture,
        primary: refs.primary,
        secondary: refs.secondary,
        draft: refs.draft,
        portrait: refs.portrait,
        images: [primary, secondary, draft, portrait] as const,
      }
    }

    if (command === 'verify') {
      const baseline = await Promise.all(
        files.map(async (file) => receiptSchema.parse(JSON.parse(await readFile(file, 'utf8')))),
      )
      for (const receipt of baseline) {
        for (let pass = 0; pass < 2; pass++) {
          check(isDeepStrictEqual(await snapshot(receipt, receipt), receipt), 'changed-baseline-image-or-link')
        }
        await renderedImage(anonymous, receipt, receipt.images[0])
        await renderedImage(anonymous, receipt, receipt.images[3])
      }
      return {
        result: 'clinic-image-reconciliation-passed',
        fixtures: baseline.length,
        repeated: true,
        ...counts(baseline),
      }
    }

    const owner = await connect(dashboard, required('MEDIA_CLINIC_PREVIEW_STAFF_STATE'))
    const foreign = await connect(dashboard, required('MEDIA_CLINIC_PREVIEW_FOREIGN_STAFF_STATE'))
    const fixture = fixtureSchema.parse({
      slug: required('MEDIA_CLINIC_PREVIEW_CLINIC_SLUG'),
      clinicId: Number(required('MEDIA_CLINIC_PREVIEW_CLINIC_ID')),
      doctorId: Number(required('MEDIA_CLINIC_PREVIEW_DOCTOR_ID')),
    })
    const { clinic, doctor } = await readFixture(fixture)
    const originalGallery = await readGallery(owner, fixture.clinicId)
    check(
      !doctor.profileImage && !clinic.thumbnail && !clinic.profileGallery?.length && !originalGallery.items.length,
      'prepare-requires-unused-synthetic-fixture',
    )
    const file = files[0]
    check(file, 'missing-receipt-path')
    await writeFile(file, JSON.stringify({ ...fixture, pending: true }), { flag: 'wx', mode: 0o600 })

    const checkDashboardMedia = async (receipt: Awaited<ReturnType<typeof snapshot>>) => {
      const { items } = await readGallery(owner, fixture.clinicId)
      check(
        isDeepStrictEqual(
          items.map(({ id }) => id),
          [receipt.primary, receipt.secondary],
        ),
        'dashboard-gallery-order-changed',
      )
      const [primary, , , portrait] = receipt.images
      for (const [image, route] of [
        [primary, dashboardImageRoute(items[0]?.url, fixture.clinicId)],
        [portrait, doctorImagePath(fixture)],
      ] as const) {
        check(
          clinicImageDigest(await fetchImage(owner, route, true)) === image.files[0]?.sha256,
          'private-image-differs',
        )
      }
      const thumbnail = primary.files.find(({ name }) => name === 'thumbnail')
      check(
        clinicImageDigest(
          await fetchImage(owner, dashboardImageRoute(items[0]?.thumbnailUrl, fixture.clinicId), true),
        ) === thumbnail?.sha256,
        'private-thumbnail-differs',
      )
    }

    const gallery = galleryPath(fixture.clinicId)
    const doctorPath = doctorImagePath(fixture)
    const upload = async (
      actor: APIRequestContext,
      route: string,
      multipart: Awaited<ReturnType<typeof syntheticUpload>>,
    ) => actor.post(route, { multipart, headers: await mutationHeaders(actor) })
    const warmColor = [184, 39, 39] as const
    const coolColor = [39, 98, 184] as const
    const [warmPrimary, newPrimary, secondaryFile, draftFile, warmDoctor, newDoctor] = await Promise.all([
      syntheticUpload(fixture, 'primary', warmColor),
      syntheticUpload(fixture, 'primary', coolColor),
      syntheticUpload(fixture, 'secondary', [146, 92, 26]),
      syntheticUpload(fixture, 'private', [39, 147, 68]),
      syntheticUpload(fixture, 'doctor', warmColor),
      syntheticUpload(fixture, 'doctor', coolColor),
    ])

    const foreignClinic = Number(required('MEDIA_CLINIC_PREVIEW_FOREIGN_CLINIC_ID'))
    check(
      foreignClinic !== fixture.clinicId && clinicImageId.safeParse(foreignClinic).success,
      'invalid-foreign-clinic',
    )
    await readClinic(foreignClinic)
    await readGallery(foreign, foreignClinic)
    for (const [route, image] of [
      [`${gallery}/media`, warmPrimary],
      [doctorPath, warmDoctor],
    ] as const) {
      const denied = await upload(foreign, route, image)
      expectStatus(denied, 'foreign-write', 403, 404)
      check(
        z.object({ code: z.string() }).parse(await denied.json()).code !== 'REQUEST_REJECTED',
        'foreign-request-failed-csrf',
      )
      checkPrivate(denied)
    }

    const uploadGallery = async (image: typeof warmPrimary) => {
      const response = await upload(owner, `${gallery}/media`, image)
      expectStatus(response, 'gallery-upload', 201)
      checkPrivate(response)
      const item = mediaItem.parse(await response.json())
      check(item.status === 'draft', 'uploaded-media-not-private')
      return item
    }
    const replaceDoctor = async (image: typeof warmDoctor) => {
      const response = await upload(owner, doctorPath, image)
      expectStatus(response, 'doctor-replacement', 200)
      checkPrivate(response)
      return z
        .object({
          cleanupPending: z.literal(false),
          profile: z.object({ image: z.object({ id: z.coerce.number().pipe(clinicImageId) }) }),
        })
        .parse(await response.json()).profile.image.id
    }
    const publish = async (primary: number, secondary: number, expectedRevision: number) => {
      const response = await owner.put(gallery, {
        headers: await mutationHeaders(owner),
        data: {
          expectedRevision,
          items: [
            { mediaId: String(primary), alt: warmPrimary.alt },
            { mediaId: String(secondary), alt: secondaryFile.alt },
          ],
        },
      })
      expectStatus(response, 'gallery-publish', 200)
      checkPrivate(response)
      const saved = galleryDocument.parse(await response.json())
      check(
        isDeepStrictEqual(
          saved.items.map(({ id }) => id),
          [primary, secondary],
        ),
        'published-gallery-order-changed',
      )
      return saved.revision
    }

    const secondary = (await uploadGallery(secondaryFile)).id
    const first = (await uploadGallery(warmPrimary)).id
    const draft = await uploadGallery(draftFile)
    const initialRevision = await publish(first, secondary, originalGallery.revision)
    const oldPortrait = await replaceDoctor(warmDoctor)
    const before = await snapshot(fixture, { primary: first, secondary, draft: draft.id, portrait: oldPortrait })
    await checkDashboardMedia(before)
    await checkColor(await renderedImage(anonymous, fixture, before.images[0]), warmColor)
    await checkColor(await renderedImage(anonymous, fixture, before.images[3]), warmColor)
    const draftRoute = dashboardImageRoute(draft.url, fixture.clinicId)
    check(
      clinicImageDigest(await fetchImage(owner, draftRoute, true)) === before.images[2].files[0]?.sha256,
      'owner-draft-image-differs',
    )
    for (const route of [draftRoute, doctorPath]) {
      const denied = await foreign.get(route)
      expectStatus(denied, 'foreign-image-read', 403, 404)
      checkPrivate(denied)
    }

    const primary = (await uploadGallery(newPrimary)).id
    await publish(primary, secondary, initialRevision)
    const portrait = await replaceDoctor(newDoctor)
    const receipt = await snapshot(fixture, { primary, secondary, draft: draft.id, portrait })
    await checkDashboardMedia(receipt)
    for (const [previous, current] of [
      [before.images[0], receipt.images[0]],
      [before.images[3], receipt.images[3]],
    ] as const) {
      check(
        previous.id !== current.id &&
          previous.files.length === current.files.length &&
          current.files.every(({ name, sha256 }) =>
            previous.files.some((file) => file.name === name && file.sha256 !== sha256),
          ),
        'replacement-kept-stale-original-or-variant',
      )
      await checkColor(await renderedImage(anonymous, fixture, current), coolColor)
      const guardedDelete = await admin.delete(`/api/${current.collection}/${current.id}`)
      expectStatus(guardedDelete, 'referenced-image-deletion-guard', 409)
    }
    check(isDeepStrictEqual(receipt.images[1], before.images[1]), 'untouched-gallery-image-changed')
    check(isDeepStrictEqual(await snapshot(fixture, receipt), receipt), 'changed-after-guarded-delete')
    await writeFile(file, JSON.stringify(receipt), { mode: 0o600 })
    return {
      result: 'clinic-image-preview-prepared',
      ...counts([receipt]),
      checks: ['same-name-replacement', 'access', 'order-and-primary', 'referenced-delete-guards'],
    }
  } finally {
    await Promise.allSettled(contexts.map((context) => context.dispose()))
    storage.destroy()
  }
}

function counts(receipts: Array<{ images: readonly VerifiedImage[] }>) {
  const images = receipts.flatMap((receipt) => receipt.images)
  return {
    originals: images.length,
    variants: images.reduce((total, { files }) => total + files.length - 1, 0),
    legacyPaths: {
      matches: images.filter(({ legacyPath }) => legacyPath === 'matches').length,
      differs: images.filter(({ legacyPath }) => legacyPath === 'differs').length,
      absent: images.filter(({ legacyPath }) => legacyPath === 'absent').length,
    },
  }
}

const [command, ...files] = process.argv.slice(2)
try {
  check(
    (command === 'prepare' && files.length === 1) || (command === 'verify' && files.length > 0),
    'usage-prepare-or-verify-receipt',
  )
  process.stdout.write(`${JSON.stringify(await run(command, files))}\n`)
} catch (error) {
  const reason = error instanceof PreviewFailure ? error.message : 'unverified-clinic-media'
  process.stderr.write(`${JSON.stringify({ result: 'clinic-image-preview-incomplete', reason })}\n`)
  process.exitCode = 1
}
