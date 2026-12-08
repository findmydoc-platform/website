// Run after the editorial pilot, against approved synthetic clinics on the shared Preview candidate.
// node --import tsx scripts/media-clinic-preview.ts prepare [--approved-fixture <private-json>] <receipt>
// node --import tsx scripts/media-clinic-preview.ts verify <receipt> [<receipt>]
// The approved fixture binds slug, clinicId, doctorId, foreignClinicId, ownerStaffId and foreignStaffId.
// For temporary assignments, set MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL to a fresh private JSONL path
// and MEDIA_CLINIC_PREVIEW_WRITE_BINDING to JSON with websiteRevision, dashboardRevision and scopePlanFingerprint.
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readFile, writeFile, type FileHandle } from 'node:fs/promises'
import { dirname } from 'node:path'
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
const clinicSlug = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
const syntheticSlug = clinicSlug.regex(/^media-migration-clinic-[a-f0-9]{12}$/u)
const clinicDocument = z.object({
  id: clinicImageId,
  slug: clinicSlug,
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
const profileRevision = z.number().int().nonnegative()
const galleryDocument = z.object({ items: z.array(mediaItem), revision: profileRevision })
const writeBindingSchema = z.strictObject({
  websiteRevision: z.string().regex(/^[a-f0-9]{40}$/u),
  dashboardRevision: z.string().regex(/^[a-f0-9]{40}$/u),
  scopePlanFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
})
const clinicWriteDocument = clinicDocument.extend({
  participationStatus: z.literal('approved'),
  group: z.null(),
  deletedAt: z.null().optional(),
  updatedAt: z.iso.datetime(),
  profileRevision,
})
const doctorWriteDocument = doctorDocument.extend({ deletedAt: z.null().optional(), updatedAt: z.iso.datetime() })
const doctorWriteAck = z.object({
  cleanupPending: z.literal(false),
  profile: z.object({ image: z.object({ id: z.coerce.number().pipe(clinicImageId) }) }),
})
const fixtureIdentity = z.object({ slug: clinicSlug, clinicId: clinicImageId, doctorId: clinicImageId })
const freshFixtureSchema = fixtureIdentity.extend({ slug: syntheticSlug })
const approvedFixtureSchema = fixtureIdentity
  .extend({ foreignClinicId: clinicImageId, ownerStaffId: clinicImageId, foreignStaffId: clinicImageId })
  .strict()
  .refine(
    ({ clinicId, foreignClinicId, ownerStaffId, foreignStaffId }) =>
      clinicId !== foreignClinicId && ownerStaffId !== foreignStaffId,
  )
const fixtureSchema = fixtureIdentity.extend({ uploadMarker: syntheticSlug.optional() })
const receiptSchema = fixtureSchema
  .extend({
    primary: clinicImageId,
    secondary: clinicImageId,
    draft: clinicImageId,
    portrait: clinicImageId,
    images: z.tuple([verifiedClinicImage, verifiedClinicImage, verifiedClinicImage, verifiedClinicImage]),
  })
  .refine(({ slug, uploadMarker }) => uploadMarker !== undefined || syntheticSlug.safeParse(slug).success)
const emptyMediaPage = z.object({ docs: z.tuple([]), totalDocs: z.literal(0) })
const foreignDraftClinic = z.object({
  id: clinicImageId,
  status: z.literal('draft'),
  participationStatus: z.literal('approved'),
})
const dashboardScope = z.object({
  schemaVersion: z.literal('clinic-scope-v1'),
  status: z.literal('approved'),
  principal: z.object({ id: z.coerce.number().pipe(clinicImageId) }),
  clinics: z.tuple([z.object({ id: z.coerce.number().pipe(clinicImageId) })]),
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

function readWriteBinding() {
  try {
    return writeBindingSchema.parse(JSON.parse(required('MEDIA_CLINIC_PREVIEW_WRITE_BINDING')))
  } catch {
    throw new PreviewFailure('invalid-clinic-write-binding')
  }
}

function protectedDigest(document: Record<string, unknown>, mutableFields: string[]) {
  const fields = Object.fromEntries(Object.entries(document).filter(([name]) => !mutableFields.includes(name)))
  const canonical = JSON.stringify(fields, (_name, value: unknown) => {
    if (!value || Array.isArray(value) || typeof value !== 'object') return value
    const record = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]]),
    )
  })
  return clinicImageDigest(Buffer.from(canonical))
}

async function journalWrite(file: FileHandle, record: object) {
  await file.appendFile(JSON.stringify(record) + '\n')
  await file.sync()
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
    extraHTTPHeaders: bypass && origin === website ? { 'x-vercel-protection-bypass': bypass } : undefined,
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
const testAlt = (fixture: Fixture, name: string) => `${fixture.uploadMarker ?? fixture.slug}-${name}`

async function readJson(context: APIRequestContext, route: string) {
  const response = await context.get(route)
  expectStatus(response, 'read-fixture', 200)
  return response.json()
}

async function readApprovedFixture(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = await file.stat()
    check(
      stat.isFile() && stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0 && stat.size <= 4096,
      'approved-fixture-requires-private-file',
    )
    const approval = approvedFixtureSchema.safeParse(JSON.parse(await file.readFile('utf8')))
    check(approval.success, 'invalid-approved-fixture')
    return approval.data
  } finally {
    await file.close()
  }
}

async function checkDashboardScope(actor: APIRequestContext, clinicId: number, staffId: number) {
  const response = await actor.get('/api/dashboard/bootstrap')
  expectStatus(response, 'dashboard-scope', 200)
  checkPrivate(response)
  const scope = dashboardScope.safeParse(await response.json())
  check(
    scope.success && scope.data.principal.id === staffId && scope.data.clinics[0].id === clinicId,
    'unexpected-dashboard-fixture-scope',
  )
}

async function checkCanonicalMediaEmpty(admin: APIRequestContext, fixture: Fixture) {
  const page = { depth: '0', limit: '1', 'select[id]': 'true', trash: 'true' }
  const clinicMedia = new URLSearchParams({ ...page, 'where[clinic][equals]': String(fixture.clinicId) })
  const doctorMedia = new URLSearchParams({
    ...page,
    'where[or][0][doctor][equals]': String(fixture.doctorId),
    'where[or][1][clinic][equals]': String(fixture.clinicId),
  })
  const lists = await Promise.all([
    readJson(admin, `/api/clinicMedia?${clinicMedia}`),
    readJson(admin, `/api/doctorMedia?${doctorMedia}`),
  ])
  check(
    lists.every((list) => emptyMediaPage.safeParse(list).success),
    'prepare-requires-unused-synthetic-fixture',
  )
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

export async function runClinicMediaPreview(
  command: 'prepare' | 'verify',
  files: string[],
  approvedFixtureFile?: string,
) {
  check(command === 'prepare' || approvedFixtureFile === undefined, 'approval-file-is-prepare-only')
  const journalPath = command === 'prepare' ? process.env.MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL?.trim() : undefined
  check(!journalPath || approvedFixtureFile, 'clinic-write-journal-requires-approved-fixture')
  const binding = journalPath ? readWriteBinding() : undefined
  const { bucket, clientConfig } = resolveS3StorageConfig({ ...process.env, VERCEL_ENV: 'preview' })
  const endpoint = new URL(clientConfig.endpoint)
  check(
    endpoint.protocol === 'https:' && endpoint.pathname.replace(/\/$/u, '') === '/storage/v1/s3',
    'invalid-preview-storage',
  )
  const storage = new S3Client(clientConfig)
  const contexts: APIRequestContext[] = []
  let journal: FileHandle | undefined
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

    const capture = async (
      fixture: Fixture,
      collection: 'clinicMedia' | 'doctorMedia',
      id: number,
      tag: string,
      expectedCreator?: number,
    ) => {
      const image = clinicImageMetadata.parse(await readJson(admin, `/api/${collection}/${id}?depth=0`))
      const alt = testAlt(fixture, tag)
      const allowsMissingAlt = collection === 'clinicMedia' && tag === 'private' && image.status === 'draft'
      check(
        image.id === id &&
          image.clinic === fixture.clinicId &&
          (image.alt === alt || (allowsMissingAlt && !image.alt)) &&
          image.filename?.includes(alt),
        'unexpected-synthetic-image',
      )
      check(collection === 'doctorMedia' ? image.doctor === fixture.doctorId : !image.doctor, 'unexpected-image-owner')
      check(
        image.createdBy?.relationTo === 'clinicStaff' &&
          (expectedCreator === undefined || image.createdBy.value === expectedCreator),
        'unexpected-image-creator',
      )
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

    const snapshot = async (fixture: Fixture, refs: ReceiptRefs, draftCreator?: number) => {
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
      const draft = await capture(fixture, 'clinicMedia', refs.draft, 'private', draftCreator)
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
          check(
            isDeepStrictEqual(await snapshot(receipt, receipt, receipt.images[2].createdBy?.value), receipt),
            'changed-baseline-image-or-link',
          )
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
    const selection = {
      slug: required('MEDIA_CLINIC_PREVIEW_CLINIC_SLUG'),
      clinicId: Number(required('MEDIA_CLINIC_PREVIEW_CLINIC_ID')),
      doctorId: Number(required('MEDIA_CLINIC_PREVIEW_DOCTOR_ID')),
    }
    const foreignClinic = Number(required('MEDIA_CLINIC_PREVIEW_FOREIGN_CLINIC_ID'))
    check(
      foreignClinic !== selection.clinicId && clinicImageId.safeParse(foreignClinic).success,
      'invalid-foreign-clinic',
    )
    const approved = approvedFixtureFile === undefined ? undefined : await readApprovedFixture(approvedFixtureFile)
    if (approved) {
      check(
        approved.slug === selection.slug &&
          approved.clinicId === selection.clinicId &&
          approved.doctorId === selection.doctorId &&
          approved.foreignClinicId === foreignClinic,
        'requested-fixture-does-not-match-approval',
      )
    }
    const fixture: Fixture = approved
      ? {
          ...fixtureIdentity.parse(selection),
          uploadMarker: `media-migration-clinic-${randomBytes(6).toString('hex')}`,
        }
      : freshFixtureSchema.parse(selection)
    const { clinic, doctor } = await readFixture(fixture)
    check(
      !doctor.profileImage && !clinic.thumbnail && !clinic.profileGallery?.length,
      'prepare-requires-unused-synthetic-fixture',
    )
    if (approved) {
      const draft = foreignDraftClinic.safeParse(await readJson(admin, `/api/clinics/${foreignClinic}?depth=0`))
      check(draft.success && draft.data.id === foreignClinic, 'expected-approved-participating-foreign-draft')
      await Promise.all([
        checkDashboardScope(owner, fixture.clinicId, approved.ownerStaffId),
        checkDashboardScope(foreign, foreignClinic, approved.foreignStaffId),
        checkCanonicalMediaEmpty(admin, fixture),
      ])
      // A gallery read can schedule abandoned-draft cleanup, so validate the foreign grant via bootstrap alone.
    } else {
      const freshForeign = await readClinic(foreignClinic)
      check(
        freshForeign.id === foreignClinic && syntheticSlug.safeParse(freshForeign.slug).success,
        'expected-fresh-synthetic-foreign-clinic',
      )
      await readGallery(foreign, foreignClinic)
    }
    const originalGallery = await readGallery(owner, fixture.clinicId)
    check(!originalGallery.items.length, 'prepare-requires-unused-synthetic-fixture')
    const file = files[0]
    check(file, 'missing-receipt-path')
    if (journalPath) {
      const directory = await open(
        dirname(journalPath),
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
      )
      try {
        const stat = await directory.stat()
        check(
          stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0,
          'clinic-write-journal-requires-private-directory',
        )
        journal = await open(
          journalPath,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_APPEND | constants.O_NOFOLLOW,
          0o600,
        )
        await directory.sync()
      } finally {
        await directory.close()
      }
    }
    await writeFile(file, JSON.stringify({ ...fixture, pending: true }), { flag: 'wx', mode: 0o600 })

    const journalFixture = approved && { ...approved, uploadMarker: fixture.uploadMarker }
    const beginWrite = <Intended extends object>(kind: 'gallery' | 'doctor', before: object, intended: Intended) => ({
      version: 1,
      kind,
      binding,
      fixture: journalFixture,
      operationId: randomBytes(12).toString('hex'),
      before,
      intended,
    })
    const readGalleryWriteState = async () => {
      const raw = await readJson(admin, `/api/clinics/${fixture.clinicId}?depth=0`)
      const live = clinicWriteDocument.parse(raw)
      check(live.id === fixture.clinicId && live.slug === fixture.slug, 'unexpected-gallery-write-clinic')
      return {
        updatedAt: live.updatedAt,
        protectedSha256: protectedDigest(raw, ['updatedAt', 'profileRevision', 'profileGallery', 'thumbnail']),
        profileRevision: live.profileRevision,
        profileGallery: live.profileGallery ?? [],
        thumbnail: live.thumbnail ?? null,
      }
    }
    const readDoctorWriteState = async () => {
      const raw = await readJson(admin, `/api/doctors/${fixture.doctorId}?depth=0`)
      const live = doctorWriteDocument.parse(raw)
      check(live.id === fixture.doctorId && live.clinic === fixture.clinicId, 'unexpected-doctor-write-clinic')
      return {
        updatedAt: live.updatedAt,
        protectedSha256: protectedDigest(raw, ['updatedAt', 'profileImage']),
        profileImage: live.profileImage ?? null,
      }
    }
    let galleryCheckpoint = journal && (await readGalleryWriteState())
    let doctorCheckpoint = journal && (await readDoctorWriteState())
    const confirmWrite = async (
      target: FileHandle,
      intent: ReturnType<typeof beginWrite>,
      ack: object,
      after: { updatedAt: string; protectedSha256: string },
      before: { updatedAt: string; protectedSha256: string },
      sources: () => Promise<VerifiedImage>[],
    ) => {
      check(
        Date.parse(after.updatedAt) > Date.parse(before.updatedAt) && after.protectedSha256 === before.protectedSha256,
        'unexpected-clinic-write-revision-or-protected-fields',
      )
      const proofs = await Promise.all(sources())
      const media = proofs.map((image) => {
        check(
          image.createdBy?.relationTo === 'clinicStaff' &&
            image.createdBy.value === approved?.ownerStaffId &&
            (image.collection === 'doctorMedia' || image.status === 'published'),
          'unexpected-clinic-write-media-owner-or-state',
        )
        return {
          id: image.id,
          clinicId: image.clinic,
          doctorId: image.doctor,
          ownerStaffId: image.createdBy.value,
          files: image.files.map(({ name, sha256 }) => ({ name, sha256 })),
        }
      })
      await journalWrite(target, { ...intent, phase: 'confirmed', ack, after, media })
    }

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
    const replaceDoctor = async (image: typeof warmDoctor, expectedPrevious: number | null) => {
      const before = journal ? await readDoctorWriteState() : undefined
      const intent =
        before &&
        beginWrite('doctor', before, {
          profileImageTag: 'doctor',
          originalSha256: clinicImageDigest(image.file.buffer),
        })
      if (journal && intent && before) {
        check(isDeepStrictEqual(doctorCheckpoint, before), 'doctor-write-checkpoint-changed')
        check(before.profileImage === expectedPrevious, 'unexpected-prior-doctor-image')
        await journalWrite(journal, { ...intent, phase: 'intent' })
      }
      const response = await upload(owner, doctorPath, image)
      expectStatus(response, 'doctor-replacement', 200)
      checkPrivate(response)
      const { cleanupPending, profile } = doctorWriteAck.parse(await response.json())
      const mediaId = profile.image.id
      if (journal && intent && before) {
        const after = await readDoctorWriteState()
        check(mediaId !== before.profileImage && after.profileImage === mediaId, 'unexpected-doctor-write-readback')
        await confirmWrite(journal, intent, { status: 200, mediaId, cleanupPending }, after, before, () => [
          capture(fixture, 'doctorMedia', mediaId, 'doctor').then((proof) => {
            check(
              proof.files.find(({ name }) => name === 'original')?.sha256 === intent.intended.originalSha256,
              'doctor-write-original-bytes-mismatch',
            )
            return proof
          }),
        ])
        doctorCheckpoint = after
      }
      return mediaId
    }
    const publish = async (primary: number, secondary: number, expectedRevision: number) => {
      const ids = [primary, secondary]
      const expected = { profileRevision: expectedRevision + 1, profileGallery: ids, thumbnail: primary }
      const before = journal ? await readGalleryWriteState() : undefined
      const intent = before && beginWrite('gallery', before, expected)
      const headers = await mutationHeaders(owner)
      if (journal && intent && before) {
        check(isDeepStrictEqual(galleryCheckpoint, before), 'gallery-write-checkpoint-changed')
        check(before.profileRevision === expectedRevision, 'unexpected-prior-gallery-revision')
        await journalWrite(journal, { ...intent, phase: 'intent' })
      }
      const response = await owner.put(gallery, {
        headers,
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
      const mediaIds = saved.items.map(({ id }) => id)
      check(isDeepStrictEqual(mediaIds, ids), 'published-gallery-order-changed')
      if (journal && intent && before) {
        check(saved.revision === expected.profileRevision, 'unexpected-gallery-write-ack-revision')
        const after = await readGalleryWriteState()
        check(
          after.profileRevision === saved.revision &&
            isDeepStrictEqual(after.profileGallery, ids) &&
            after.thumbnail === primary,
          'unexpected-gallery-write-readback',
        )
        await confirmWrite(journal, intent, { status: 200, revision: saved.revision, mediaIds }, after, before, () => [
          capture(fixture, 'clinicMedia', primary, 'primary'),
          capture(fixture, 'clinicMedia', secondary, 'secondary'),
        ])
        galleryCheckpoint = after
      }
      return saved.revision
    }

    const secondary = (await uploadGallery(secondaryFile)).id
    const first = (await uploadGallery(warmPrimary)).id
    const draft = await uploadGallery(draftFile)
    const initialRevision = await publish(first, secondary, originalGallery.revision)
    const oldPortrait = await replaceDoctor(warmDoctor, null)
    const before = await snapshot(
      fixture,
      { primary: first, secondary, draft: draft.id, portrait: oldPortrait },
      approved?.ownerStaffId,
    )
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
    const portrait = await replaceDoctor(newDoctor, oldPortrait)
    const receipt = await snapshot(fixture, { primary, secondary, draft: draft.id, portrait }, approved?.ownerStaffId)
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
    check(
      isDeepStrictEqual(await snapshot(fixture, receipt, approved?.ownerStaffId), receipt),
      'changed-after-guarded-delete',
    )
    await writeFile(file, JSON.stringify(receipt), { mode: 0o600 })
    return {
      result: 'clinic-image-preview-prepared',
      ...counts([receipt]),
      checks: ['same-name-replacement', 'access', 'order-and-primary', 'referenced-delete-guards'],
    }
  } finally {
    await Promise.allSettled(contexts.map((context) => context.dispose()))
    storage.destroy()
    await journal?.close()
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

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2)
  const usingApproval = command === 'prepare' && args[0] === '--approved-fixture'
  const files = usingApproval ? args.slice(2) : args
  try {
    check(
      (command === 'prepare' && (usingApproval ? args.length === 3 : args.length === 1)) ||
        (command === 'verify' && files.length > 0),
      'usage-prepare-or-verify-receipt',
    )
    const result = await runClinicMediaPreview(command, files, usingApproval ? args[1] : undefined)
    process.stdout.write(JSON.stringify(result) + '\n')
  } catch (error) {
    const reason = error instanceof PreviewFailure ? error.message : 'unverified-clinic-media'
    process.stderr.write(`${JSON.stringify({ result: 'clinic-image-preview-incomplete', reason })}\n`)
    process.exitCode = 1
  }
}
