import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { request, type APIRequestContext } from '@playwright/test'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { runClinicMediaPreview } from '../../../scripts/media-clinic-preview'

const approved = {
  slug: 'synthetic-legacy-clinic',
  clinicId: 81,
  doctorId: 27,
  foreignClinicId: 46,
  ownerStaffId: 307,
  foreignStaffId: 403,
}
const gallery = '/api/dashboard/clinics/81/gallery'
const writeBinding = {
  websiteRevision: 'a'.repeat(40),
  dashboardRevision: 'b'.repeat(40),
  scopePlanFingerprint: 'c'.repeat(64),
}
const earlier = '2026-01-01T10:00:00.000Z'
const later = '2026-01-01T10:00:01.000Z'
const replacementTime = '2026-01-01T10:00:02.000Z'
const sampleImage = Buffer.from('synthetic image content')
const doctorImage = '/api/dashboard/clinics/81/doctors/27/image'
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const foreignGallery = '/api/dashboard/clinics/46/gallery'
let folder: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'clinic-preview-test-'))
  vi.stubEnv('MEDIA_PILOT_ADMIN_STATE', 'test-admin')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_STAFF_STATE', 'test-owner')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_FOREIGN_STAFF_STATE', 'test-foreign')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_CLINIC_SLUG', approved.slug)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_CLINIC_ID', String(approved.clinicId))
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_DOCTOR_ID', String(approved.doctorId))
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_FOREIGN_CLINIC_ID', String(approved.foreignClinicId))
  vi.stubEnv('S3_ENDPOINT', 'https://storage.example.supabase.co/storage/v1/s3')
  vi.stubEnv('S3_BUCKET', 'synthetic-preview')
  vi.stubEnv('S3_ACCESS_KEY_ID', 'test-key-id')
  vi.stubEnv('S3_SECRET_ACCESS_KEY', 'test-key-value')
  vi.stubEnv('S3_REGION', 'eu-central-1')
})

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await rm(folder, { recursive: true, force: true })
})

async function recordApproval() {
  const file = join(folder, 'approval.json')
  await writeFile(file, JSON.stringify(approved), { mode: 0o600 })
  return file
}

function response(status: number, body: unknown) {
  return {
    status: () => status,
    headers: () => ({ 'cache-control': 'private, no-store' }),
    json: async () => body,
  }
}

function preview(
  options: {
    slug?: string
    doctorClinic?: number
    existingDoctorImage?: number
    foreignId?: number
    foreignStatus?: string
    participation?: string
    foreignCanAccessOwner?: boolean
    existingClinicMedia?: boolean
    existingDoctorMedia?: boolean
    reconcile?: boolean
    journal?: string
    writeDoctor?: boolean
    replacePortraitTwice?: boolean
    substituteDoctorBytes?: boolean
    modifiedClinic?: boolean
    imageOverride?: {
      id: number
      fields: { alt?: string | null; filename?: string; createdBy?: { relationTo: 'clinicStaff'; value: number } }
    }
  } = {},
) {
  const attempts: Array<{ actor: string; route: string; alt?: string; filename?: string; originalSha256?: string }> = []
  const uploaded = new Map<number, { alt: string; buffer: Buffer; collection: 'clinicMedia' | 'doctorMedia' }>()
  let published: number[] = []
  let galleryRevision = 1
  let portraitId: number | undefined
  let portraitReads = 0

  const location = (id: number, alt: string, collection: string, suffix = '') => {
    const filename = `${id}-${alt}${suffix}.png`
    return { filename, url: `/api/${collection}/file/${filename}` }
  }
  const dashboardFile = (id: number) => `${gallery}/image?token=${id}`
  const mediaBytes = (id: number) => {
    const media = uploaded.get(id)
    if (!media) throw new Error('Unknown synthetic image ID')
    return options.substituteDoctorBytes && media.collection === 'doctorMedia' ? sampleImage : media.buffer
  }
  const imageResponse = (id: number) => ({
    ...response(200, {}),
    headers: () => ({ 'cache-control': 'private, no-store', 'content-type': 'image/png' }),
    body: async () => mediaBytes(id),
  })
  if (options.journal) {
    vi.spyOn(S3Client.prototype, 'send').mockImplementation((command) => {
      if (!(command instanceof GetObjectCommand)) throw new Error('Unexpected Preview object request')
      const id = /\/(\d+)-/u.exec(command.input.Key ?? '')?.[1]
      return Promise.resolve({ Body: { transformToByteArray: async () => mediaBytes(Number(id)) } } as never)
    })
  }

  vi.spyOn(request, 'newContext').mockImplementation(async ({ storageState } = {}) => {
    const actor = String(storageState)
    return {
      dispose: async () => undefined,
      storageState: async () => ({
        cookies: [{ name: 'clinic_dashboard_csrf', domain: 'clinics.preview.findmydoc.eu', value: 'sample-token' }],
      }),
      get: async (route: string) => {
        if (actor === 'test-admin') {
          const url = new URL(route, 'https://preview.findmydoc.eu')
          for (const [collection, relationship, id, hasExisting] of [
            ['clinicMedia', 'where[clinic][equals]', '81', options.existingClinicMedia],
            ['doctorMedia', 'where[or][0][doctor][equals]', '27', options.existingDoctorMedia],
          ] as const) {
            if (url.pathname === `/api/${collection}` && url.searchParams.get(relationship) === id) {
              return response(200, hasExisting ? { docs: [{ id: 109 }], totalDocs: 1 } : { docs: [], totalDocs: 0 })
            }
          }
          if (route === '/api/clinics/81?depth=0') {
            return response(200, {
              id: 81,
              slug: options.slug ?? approved.slug,
              name: options.modifiedClinic && published.length ? 'Edited fixture' : 'Synthetic clinic',
              status: 'approved',
              profileGallery: options.reconcile ? [11, 12] : published,
              thumbnail: options.reconcile ? 11 : published[0],
              participationStatus: 'approved',
              group: null,
              updatedAt: galleryRevision === 3 ? replacementTime : published.length ? later : earlier,
              profileRevision: galleryRevision,
            })
          }
          if (route === '/api/doctors/27?depth=0') {
            return response(200, {
              id: 27,
              clinic: options.doctorClinic ?? 81,
              active: true,
              profileImage: options.reconcile ? 14 : (portraitId ?? options.existingDoctorImage),
              updatedAt: portraitId === 16 ? replacementTime : portraitId ? later : earlier,
            })
          }
          const [, collection, mediaId] = /^\/api\/(clinicMedia|doctorMedia)\/(\d+)\?depth=0$/u.exec(route) ?? []
          const id = Number(mediaId)
          const media = uploaded.get(id)
          if (media && media.collection === collection) {
            if (collection === 'doctorMedia' && !options.replacePortraitTwice && portraitReads++ > 0) {
              return response(503, {})
            }
            return response(200, {
              ...location(id, media.alt, collection),
              id,
              clinic: approved.clinicId,
              ...(collection === 'doctorMedia' ? { doctor: approved.doctorId } : {}),
              alt: media.alt,
              status: published.includes(id) ? 'published' : 'draft',
              createdBy: { relationTo: 'clinicStaff', value: approved.ownerStaffId },
              sizes: { thumbnail: location(id, media.alt, collection, '-thumbnail') },
              ...(options.imageOverride?.id === id ? options.imageOverride.fields : {}),
            })
          }
          if (options.reconcile && route === '/api/clinicMedia/11?depth=0') return response(503, {})
          if (route === '/api/clinics/46?depth=0') {
            return response(200, {
              id: options.foreignId ?? 46,
              slug: 'foreign-test-clinic',
              status: options.foreignStatus ?? 'draft',
              participationStatus: options.participation ?? 'approved',
            })
          }
        }
        if (actor === 'test-owner' || actor === 'test-foreign') {
          if (route === '/api/dashboard/bootstrap') {
            const owner = actor === 'test-owner'
            return response(200, {
              schemaVersion: 'clinic-scope-v1',
              status: 'approved',
              principal: { id: owner ? '307' : '403' },
              clinics: (owner ? ['81'] : options.foreignCanAccessOwner ? ['46', '81'] : ['46']).map((id) => ({ id })),
            })
          }
          if (actor === 'test-owner' && route === gallery) {
            return response(200, {
              items: published.map((id) => ({
                id,
                status: 'published',
                url: dashboardFile(id),
                thumbnailUrl: dashboardFile(id),
              })),
              revision: galleryRevision,
            })
          }
        }
        if (options.journal) {
          const fileId = /^\/api\/(?:clinicMedia|doctorMedia)\/file\/(\d+)-/u.exec(route)?.[1]
          if (fileId) {
            if (actor === 'undefined' && !published.includes(Number(fileId)) && Number(fileId) !== portraitId) {
              return response(404, {})
            }
            return imageResponse(Number(fileId))
          }
          if (route === `/clinics/${approved.slug}` && portraitId) {
            const urls = [...published, portraitId].map((id) => {
              const media = uploaded.get(id)
              if (!media) throw new Error('Unknown published image')
              return location(id, media.alt, media.collection).url
            })
            return {
              ...response(200, {}),
              ok: () => true,
              text: async () => urls.map((url) => `<img src="${url}">`).join(''),
            }
          }
          const galleryFileId = /\/gallery\/image\?token=(\d+)$/u.exec(route)?.[1]
          if (route === doctorImage || galleryFileId) {
            return actor === 'test-foreign'
              ? response(403, {})
              : imageResponse(galleryFileId ? Number(galleryFileId) : (portraitId ?? 0))
          }
        }
        throw new Error('Unexpected Preview fixture read')
      },
      post: async (
        route: string,
        { multipart }: { multipart?: { alt: string; file: { name: string; buffer: Buffer } } },
      ) => {
        attempts.push({
          actor,
          route,
          alt: multipart?.alt,
          filename: multipart?.file.name,
          originalSha256: multipart && sha256(multipart.file.buffer),
        })
        if (actor === 'test-foreign') return response(403, { code: 'CLINIC_FORBIDDEN' })
        if (options.journal && route === `${gallery}/media` && multipart) {
          const id = 11 + uploaded.size
          uploaded.set(id, { alt: multipart.alt, buffer: multipart.file.buffer, collection: 'clinicMedia' })
          return response(201, { id, status: 'draft', url: dashboardFile(id) })
        }
        if (options.journal && options.writeDoctor && route === doctorImage && multipart) {
          expect((await readJournal(options.journal)).at(-1)).toMatchObject({
            phase: 'intent',
            kind: 'doctor',
            intended: { originalSha256: sha256(multipart.file.buffer) },
          })
          portraitId = 11 + uploaded.size
          uploaded.set(portraitId, { alt: multipart.alt, buffer: multipart.file.buffer, collection: 'doctorMedia' })
          return response(200, { cleanupPending: false, profile: { image: { id: portraitId } } })
        }
        return response(503, {})
      },
      put: async (route: string, { data }: { data: { items: Array<{ mediaId: string }> } }) => {
        if (!options.journal || actor !== 'test-owner' || route !== gallery) throw new Error('Unexpected gallery write')
        expect((await readJournal(options.journal)).at(-1)).toMatchObject({ phase: 'intent', kind: 'gallery' })
        published = data.items.map(({ mediaId }) => Number(mediaId))
        galleryRevision++
        return response(200, {
          revision: galleryRevision,
          items: published.map((id) => ({ id, status: 'published', url: '/synthetic' })),
        })
      },
      delete: async () => response(409, {}),
    } as unknown as APIRequestContext
  })
  return attempts
}

it('prepares an exactly approved legacy fixture with a separate synthetic upload marker and a read-only draft foreign clinic', async () => {
  const attempts = preview()
  const file = await recordApproval()
  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'gallery-upload-http-503',
  )
  expect(attempts.at(-1)).toMatchObject({
    actor: 'test-owner',
    route: gallery + '/media',
    alt: expect.stringMatching(/^media-migration-clinic-[a-f0-9]{12}-secondary$/u),
  })
  expect(attempts.some(({ route }) => route.startsWith(foreignGallery))).toBe(false)
})

it('restricts the Website protection credential to Website requests', async () => {
  vi.stubEnv('MEDIA_PILOT_VERCEL_BYPASS', 'website-protection-test-value')
  preview()
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'gallery-upload-http-503',
  )

  const contexts = vi.mocked(request.newContext).mock.calls.map(([options]) => options)
  expect(contexts).toHaveLength(4)
  const protectedContexts = contexts
    .map((options) => [options?.baseURL, options?.extraHTTPHeaders?.['x-vercel-protection-bypass']])
    .filter(([, header]) => header !== undefined)
  expect(protectedContexts).toEqual([
    ['https://preview.findmydoc.eu', 'website-protection-test-value'],
    ['https://preview.findmydoc.eu', 'website-protection-test-value'],
  ])
})

it('retains the fresh synthetic slug requirement when no private approval is supplied', async () => {
  const attempts = preview()
  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')])).rejects.toThrow('invalid_format')
  expect(attempts).toEqual([])
})

it('rejects a safe-looking slug that differs from the private approval before any upload', async () => {
  const attempts = preview()
  const file = await recordApproval()
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_CLINIC_SLUG', 'synthetic-different-clinic')
  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'requested-fixture-does-not-match-approval',
  )
  expect(attempts).toEqual([])
})

it.each([
  ['different clinic slug', { slug: 'synthetic-renamed-clinic' }, 'unexpected-clinic-or-doctor'],
  ['doctor linked elsewhere', { doctorClinic: 46 }, 'unexpected-clinic-or-doctor'],
  ['existing doctor image', { existingDoctorImage: 109 }, 'prepare-requires-unused-synthetic-fixture'],
  ['unreferenced clinic image', { existingClinicMedia: true }, 'prepare-requires-unused-synthetic-fixture'],
  ['unreferenced doctor image', { existingDoctorMedia: true }, 'prepare-requires-unused-synthetic-fixture'],
  ['different foreign clinic ID', { foreignId: 82 }, 'expected-approved-participating-foreign-draft'],
  ['published foreign clinic', { foreignStatus: 'approved' }, 'expected-approved-participating-foreign-draft'],
  [
    'foreign clinic with pending participation',
    { participation: 'pending' },
    'expected-approved-participating-foreign-draft',
  ],
  ['foreign staff with owner access', { foreignCanAccessOwner: true }, 'unexpected-dashboard-fixture-scope'],
])('stops before preparing a receipt or uploading with %s', async (_label, options, reason) => {
  const attempts = preview(options)
  const file = await recordApproval()
  const receipt = join(folder, 'receipt.json')
  await expect(runClinicMediaPreview('prepare', [receipt], file)).rejects.toThrow(reason)
  await expect(readFile(receipt)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(attempts).toEqual([])
})

it.each([
  ['fresh fixture receipts without a separate marker', 'media-migration-clinic-012345abcdef', undefined],
  ['legacy fixture receipts with a separate marker', approved.slug, 'media-migration-clinic-012345abcdef'],
])('accepts %s into the read-only replay', async (_label, slug, uploadMarker) => {
  const attempts = preview({ slug, reconcile: true })
  const images = [11, 12, 13, 14].map((id) => ({
    id,
    clinic: approved.clinicId,
    doctor: id === 14 ? approved.doctorId : null,
    status: id === 13 ? 'draft' : 'published',
    createdBy: { relationTo: 'clinicStaff', value: approved.ownerStaffId },
    collection: id === 14 ? 'doctorMedia' : 'clinicMedia',
    legacyPath: 'absent',
    files: [{ name: 'original', url: '/example.png', key: 'example.png', sha256: 'a'.repeat(64) }],
  }))
  const receipt = join(folder, 'receipt.json')
  await writeFile(
    receipt,
    JSON.stringify({
      slug,
      clinicId: approved.clinicId,
      doctorId: approved.doctorId,
      uploadMarker,
      primary: 11,
      secondary: 12,
      draft: 13,
      portrait: 14,
      images,
    }),
  )
  await expect(runClinicMediaPreview('verify', [receipt])).rejects.toThrow('read-fixture-http-503')
  expect(attempts).toEqual([])
})

async function readJournal(path: string) {
  return (await readFile(path, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown)
}

it('syncs the gallery intent before the PUT and confirms only the native revision and scoped readback', async () => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  preview({ journal })
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'doctor-replacement-http-503',
  )

  const galleryWrite = {
    version: 1,
    kind: 'gallery',
    binding: writeBinding,
    fixture: { ...approved, uploadMarker: expect.stringMatching(/^media-migration-clinic-[a-f0-9]{12}$/u) },
    before: { updatedAt: earlier, profileRevision: 1, profileGallery: [], thumbnail: null },
    intended: { profileRevision: 2, profileGallery: [12, 11], thumbnail: 12 },
  }
  expect(await readJournal(journal)).toMatchObject([
    { ...galleryWrite, phase: 'intent' },
    {
      ...galleryWrite,
      phase: 'confirmed',
      ack: { status: 200, revision: 2, mediaIds: [12, 11] },
      after: { updatedAt: later, profileRevision: 2, profileGallery: [12, 11], thumbnail: 12 },
      media: [
        { id: 12, clinicId: 81, ownerStaffId: 307 },
        { id: 11, clinicId: 81, ownerStaffId: 307 },
      ],
    },
    { phase: 'intent', kind: 'doctor' },
  ])
  expect(await readFile(journal, 'utf8')).not.toMatch(/https?:|example\.supabase|sample-token|file\//u)
})

it('binds the portrait acknowledgement to the new doctor relation and protected revision', async () => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  preview({ journal, writeDoctor: true })
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'read-fixture-http-503',
  )

  const [, , intent, confirmation] = await readJournal(journal)
  expect(intent).toMatchObject({ phase: 'intent', kind: 'doctor', before: { updatedAt: earlier, profileImage: null } })
  expect(confirmation).toMatchObject({
    phase: 'confirmed',
    kind: 'doctor',
    operationId: (intent as { operationId: string }).operationId,
    ack: { status: 200, mediaId: 14, cleanupPending: false },
    after: { updatedAt: later, profileImage: 14 },
    media: [{ id: 14, clinicId: 81, doctorId: 27, ownerStaffId: 307 }],
  })
})

it('holds the write intent when another clinic field changed during the gallery PUT', async () => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  preview({ journal, modifiedClinic: true })
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'unexpected-clinic-write-revision-or-protected-fields',
  )
  expect(await readJournal(journal)).toMatchObject([{ phase: 'intent', kind: 'gallery' }])
})

it('records and confirms distinct original digests for two doctor uploads with the same filename', async () => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  const attempts = preview({ journal, writeDoctor: true, replacePortraitTwice: true })
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).resolves.toMatchObject({
    result: 'clinic-image-preview-prepared',
  })

  const [warm, cool] = attempts.filter(({ actor, route }) => actor === 'test-owner' && route === doctorImage)
  if (!warm?.originalSha256 || !cool?.originalSha256) throw new Error('Expected two doctor uploads')
  expect(warm.filename).toBe(cool.filename)
  expect(warm.originalSha256).not.toBe(cool.originalSha256)
  const writes = (await readJournal(journal)).filter((entry) => (entry as { kind: string }).kind === 'doctor')
  expect(writes).toMatchObject([
    { phase: 'intent', intended: { originalSha256: warm.originalSha256 } },
    {
      phase: 'confirmed',
      media: [
        { files: [expect.objectContaining({ name: 'original', sha256: warm.originalSha256 }), expect.anything()] },
      ],
    },
    { phase: 'intent', intended: { originalSha256: cool.originalSha256 } },
    {
      phase: 'confirmed',
      media: [
        { files: [expect.objectContaining({ name: 'original', sha256: cool.originalSha256 }), expect.anything()] },
      ],
    },
  ])
})

it('reconciles a private gallery draft without alt text in the approved fixture', async () => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  preview({ journal, writeDoctor: true, replacePortraitTwice: true, imageOverride: { id: 13, fields: { alt: null } } })
  const file = await recordApproval()
  const receipt = join(folder, 'receipt.json')

  await expect(runClinicMediaPreview('prepare', [receipt], file)).resolves.toMatchObject({
    result: 'clinic-image-preview-prepared',
  })

  expect(JSON.parse(await readFile(receipt, 'utf8'))).toMatchObject({
    draft: 13,
    images: [
      expect.anything(),
      expect.anything(),
      {
        id: 13,
        status: 'draft',
        createdBy: { relationTo: 'clinicStaff', value: approved.ownerStaffId },
        files: [{ name: 'original' }, { name: 'thumbnail' }],
      },
      expect.anything(),
    ],
  })
  await expect(runClinicMediaPreview('verify', [receipt])).resolves.toMatchObject({
    result: 'clinic-image-reconciliation-passed',
    repeated: true,
  })
})

it.each([
  ['a published gallery image without alt text', { id: 12, fields: { alt: null } }, 'unexpected-synthetic-image'],
  ['a portrait without alt text', { id: 14, fields: { alt: null } }, 'unexpected-synthetic-image'],
  ['a draft with different alt text', { id: 13, fields: { alt: 'Other draft' } }, 'unexpected-synthetic-image'],
  [
    'a draft without its synthetic filename',
    { id: 13, fields: { alt: null, filename: '13-other.png' } },
    'unexpected-synthetic-image',
  ],
  [
    'a draft owned by the other clinic staff member',
    {
      id: 13,
      fields: { alt: null, createdBy: { relationTo: 'clinicStaff' as const, value: approved.foreignStaffId } },
    },
    'unexpected-image-creator',
  ],
])('stops before replacement when it finds %s', async (_label, imageOverride, reason) => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  const attempts = preview({ journal, writeDoctor: true, replacePortraitTwice: true, imageOverride })
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(reason)

  const filenames = attempts.flatMap(({ actor, filename }) => (actor === 'test-owner' && filename ? [filename] : []))
  expect(new Set(filenames).size).toBe(filenames.length)
})

it('holds the doctor write when Website and Storage agree on a different original from the uploaded bytes', async () => {
  const journal = join(folder, 'writes.jsonl')
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_JOURNAL', journal)
  vi.stubEnv('MEDIA_CLINIC_PREVIEW_WRITE_BINDING', JSON.stringify(writeBinding))
  preview({ journal, writeDoctor: true, substituteDoctorBytes: true })
  const file = await recordApproval()

  await expect(runClinicMediaPreview('prepare', [join(folder, 'receipt.json')], file)).rejects.toThrow(
    'doctor-write-original-bytes-mismatch',
  )
  expect((await readJournal(journal)).filter((entry) => (entry as { kind: string }).kind === 'doctor')).toMatchObject([
    { phase: 'intent' },
  ])
})
