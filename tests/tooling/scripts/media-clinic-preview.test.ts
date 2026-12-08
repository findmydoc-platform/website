import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
  } = {},
) {
  const attempts: Array<{ actor: string; route: string; alt?: string }> = []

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
              status: 'approved',
              profileGallery: options.reconcile ? [11, 12] : [],
              thumbnail: options.reconcile ? 11 : undefined,
            })
          }
          if (route === '/api/doctors/27?depth=0') {
            return response(200, {
              id: 27,
              clinic: options.doctorClinic ?? 81,
              active: true,
              profileImage: options.reconcile ? 14 : options.existingDoctorImage,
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
            return response(200, { items: [], revision: 1 })
          }
        }
        throw new Error('Unexpected Preview fixture read')
      },
      post: async (route: string, { multipart }: { multipart?: { alt?: string } }) => {
        attempts.push({ actor, route, alt: multipart?.alt })
        return actor === 'test-foreign' ? response(403, { code: 'CLINIC_FORBIDDEN' }) : response(503, {})
      },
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
