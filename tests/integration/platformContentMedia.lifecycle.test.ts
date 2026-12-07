import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { randomUUID } from 'crypto'
import sharp from 'sharp'
import { getPayload, handleEndpoints } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { asStaffPayloadUser } from '../fixtures/clinicUserFixtures'
import { createTinyPngFile } from '../fixtures/mediaFile'
import type { ClinicStaff, Patient, PlatformContentMedia, PlatformStaff } from '@/payload-types'
import { resolveS3StorageConfig } from '@/plugins/storageConfig'

const storageConfig = resolveS3StorageConfig({
  DEPLOYMENT_ENVIRONMENT: 'test',
  S3_TEST_ENDPOINT: process.env.S3_TEST_ENDPOINT,
})

const storageObjectUrl = (storagePath: string): string =>
  new URL(`${storageConfig.bucket}/${storagePath}`, `${storageConfig.clientConfig.endpoint}/`).toString()

const requestPayloadFile = async (fileUrl: string, range?: string): Promise<Response> =>
  handleEndpoints({
    config,
    request: new Request(new URL(fileUrl, 'https://payload-proxy.test'), {
      headers: range ? { range } : undefined,
    }),
  })

const requireMediaUrl = (value: string | null | undefined): string => {
  if (!value) {
    throw new Error('Expected uploaded media to expose a Payload file URL')
  }

  return value
}

describe('PlatformContentMedia integration - lifecycle', () => {
  let payload: Payload
  const slugPrefix = testSlug('platformContentMedia.lifecycle.test.ts')
  const createdMediaIds: Array<number> = []
  const createdPlatformStaffIds: Array<number> = []
  const createdClinicStaffIds: Array<number> = []
  const createdPatientIds: Array<number> = []

  const uniqueSupabaseUserId = (suffix: string) => `${slugPrefix}-${suffix}-${randomUUID()}`

  const createPlatformUser = async (suffix: string) => {
    const platformStaff = (await payload.create({
      collection: 'platformStaff',
      data: {
        email: `${slugPrefix}-${suffix}@findmydoc.eu`,
        supabaseUserId: uniqueSupabaseUserId(suffix),
        firstName: 'Platform',
        lastName: `User-${suffix}`,
        role: 'support',
      },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })) as PlatformStaff

    createdPlatformStaffIds.push(platformStaff.id)
    return platformStaff
  }

  const createClinicUser = async (suffix: string) => {
    const clinicStaff = (await payload.create({
      collection: 'clinicStaff',
      data: {
        email: `${slugPrefix}-clinic-${suffix}@example.com`,
        supabaseUserId: uniqueSupabaseUserId(`clinic-${suffix}`),
        firstName: 'Clinic',
        lastName: `User-${suffix}`,
        status: 'pending',
      },
      overrideAccess: true,
    })) as ClinicStaff

    createdClinicStaffIds.push(clinicStaff.id)
    return clinicStaff
  }

  const createPatientUser = async (suffix: string) => {
    const patient = (await payload.create({
      collection: 'patients',
      data: {
        email: `${slugPrefix}-patient-${suffix}@example.com`,
        supabaseUserId: uniqueSupabaseUserId(`patient-${suffix}`),
        firstName: 'Patient',
        lastName: `User-${suffix}`,
      },
      overrideAccess: true,
    })) as Patient

    createdPatientIds.push(patient.id)
    return patient
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
  })

  afterEach(async () => {
    await cleanupTrackedDocs(payload, [
      { collection: 'platformContentMedia', ids: createdMediaIds },
      { collection: 'patients', ids: createdPatientIds },
      { collection: 'clinicStaff', ids: createdClinicStaffIds },
      { collection: 'platformStaff', ids: createdPlatformStaffIds },
    ])
  })

  it('creates media with createdBy and computed storage path', async () => {
    const platformUser = await createPlatformUser('create')

    const created = (await payload.create({
      collection: 'platformContentMedia',
      data: {
        alt: 'Hero image',
      } as Partial<PlatformContentMedia>,
      file: createTinyPngFile(`${slugPrefix}-hero.png`),
      user: asStaffPayloadUser(platformUser),
      draft: false,
      depth: 0,
      overrideAccess: false,
    } as Parameters<Payload['create']>[0])) as PlatformContentMedia

    createdMediaIds.push(created.id)

    expect(created.createdBy).toBe(platformUser.id)
    expect(created.filename).toMatch(/^[a-f0-9]{10}-.*\.png$/)
    expect(created.storagePath).toMatch(/^platform\/[a-f0-9]{10}-.*\.png$/)
  })

  it('streams full and ranged media through the Payload proxy without exposing S3Mock', async () => {
    const platformUser = await createPlatformUser('s3-storage')
    const file = createTinyPngFile(`${slugPrefix}-s3-storage.png`)
    const created = (await payload.create({
      collection: 'platformContentMedia',
      data: {
        alt: 'S3 storage image',
      } as Partial<PlatformContentMedia>,
      file,
      user: asStaffPayloadUser(platformUser),
      draft: false,
      depth: 0,
      overrideAccess: false,
    } as Parameters<Payload['create']>[0])) as PlatformContentMedia

    createdMediaIds.push(created.id)
    const createdUrl = requireMediaUrl(created.url)

    const proxyResponse = await requestPayloadFile(createdUrl)
    expect(proxyResponse.status).toBe(200)
    expect(proxyResponse.headers.get('content-type')).toContain('image/png')
    expect(Buffer.from(await proxyResponse.arrayBuffer())).toEqual(file.data)

    const rangeResponse = await requestPayloadFile(createdUrl, 'bytes=0-7')
    expect(rangeResponse.status).toBe(206)
    expect(rangeResponse.headers.get('content-range')).toBe(`bytes 0-7/${file.data.length}`)
    expect(Buffer.from(await rangeResponse.arrayBuffer())).toEqual(file.data.subarray(0, 8))

    expect(createdUrl).not.toContain('s3mock')
    expect(createdUrl).not.toContain('localhost:9091')
    expect(createdUrl).not.toContain(storageConfig.clientConfig.endpoint)
    expect(new URL(createdUrl, 'https://payload-proxy.test').pathname).toBe(
      `/api/platformContentMedia/file/${created.filename}`,
    )

    const objectResponse = await fetch(storageObjectUrl(created.storagePath))
    expect(objectResponse.status).toBe(200)
    expect(Buffer.from(await objectResponse.arrayBuffer())).toEqual(file.data)

    await payload.delete({
      collection: 'platformContentMedia',
      id: created.id,
      overrideAccess: true,
    })
    createdMediaIds.splice(createdMediaIds.indexOf(created.id), 1)

    expect((await fetch(storageObjectUrl(created.storagePath))).status).toBe(404)
  })

  it('removes the previous object on replacement and the active object on delete', async () => {
    const platformUser = await createPlatformUser('replace-delete')
    const originalFile = createTinyPngFile(`${slugPrefix}-replace-original.png`)
    const created = (await payload.create({
      collection: 'platformContentMedia',
      data: {
        alt: 'Original storage image',
      } as Partial<PlatformContentMedia>,
      file: originalFile,
      user: asStaffPayloadUser(platformUser),
      draft: false,
      depth: 0,
      overrideAccess: false,
    } as Parameters<Payload['create']>[0])) as PlatformContentMedia

    createdMediaIds.push(created.id)

    const originalStoragePath = created.storagePath
    expect((await fetch(storageObjectUrl(originalStoragePath))).status).toBe(200)

    const replacementFile = createTinyPngFile(`${slugPrefix}-replace-current.png`)
    const updated = (await payload.update({
      collection: 'platformContentMedia',
      id: created.id,
      data: {
        alt: 'Replacement storage image',
      },
      file: replacementFile,
      user: asStaffPayloadUser(platformUser),
      draft: false,
      depth: 0,
      overrideAccess: false,
    } as Parameters<Payload['update']>[0])) as PlatformContentMedia

    expect(updated.storagePath).not.toBe(originalStoragePath)
    expect((await fetch(storageObjectUrl(originalStoragePath))).status).toBe(404)

    const currentObjectResponse = await fetch(storageObjectUrl(updated.storagePath))
    expect(currentObjectResponse.status).toBe(200)
    expect(Buffer.from(await currentObjectResponse.arrayBuffer())).toEqual(replacementFile.data)

    await payload.delete({
      collection: 'platformContentMedia',
      id: updated.id,
      overrideAccess: true,
    })
    createdMediaIds.splice(createdMediaIds.indexOf(updated.id), 1)

    expect((await fetch(storageObjectUrl(updated.storagePath))).status).toBe(404)
  })

  it('delivers new original and variant bytes after an upload replaces the same source filename', async () => {
    const platformUser = await createPlatformUser('same-name')
    const name = `${slugPrefix}-same-name.png`
    const upload = async (background: string) => {
      const data = await sharp({ create: { width: 1400, height: 900, channels: 3, background } })
        .png()
        .toBuffer()
      return { name, data, size: data.length, mimetype: 'image/png' }
    }

    const initial = await upload('#b82727')
    const created = await payload.create({
      collection: 'platformContentMedia',
      data: { alt: 'Synthetic image' } as PlatformContentMedia,
      file: initial,
      user: asStaffPayloadUser(platformUser),
      overrideAccess: false,
      depth: 0,
    })
    createdMediaIds.push(created.id)

    const contents = async (url: string | null | undefined) => {
      const response = await requestPayloadFile(requireMediaUrl(url))
      expect(response.status).toBe(200)
      return Buffer.from(await response.arrayBuffer())
    }
    expect(await contents(created.url)).toEqual(initial.data)
    const previousThumbnail = await contents(created.sizes?.thumbnail?.url)

    const replacement = await upload('#2762b8')
    const updated = await payload.update({
      collection: 'platformContentMedia',
      id: created.id,
      data: { alt: 'Synthetic image' },
      file: replacement,
      user: asStaffPayloadUser(platformUser),
      overrideAccess: false,
      depth: 0,
    })

    expect(updated.id).toBe(created.id)
    expect(await contents(updated.url)).toEqual(replacement.data)
    const thumbnail = await contents(updated.sizes?.thumbnail?.url)
    expect(thumbnail.equals(previousThumbnail)).toBe(false)
    expect((await sharp(thumbnail).stats()).channels.slice(0, 3).map(({ mean }) => mean)).toEqual([39, 98, 184])
  })

  it('updates metadata without changing createdBy', async () => {
    const platformUser = await createPlatformUser('update')

    const created = (await payload.create({
      collection: 'platformContentMedia',
      data: {
        alt: 'Before alt',
      } as Partial<PlatformContentMedia>,
      file: createTinyPngFile(`${slugPrefix}-alt.png`),
      user: asStaffPayloadUser(platformUser),
      draft: false,
      depth: 0,
      overrideAccess: false,
    } as Parameters<Payload['create']>[0])) as PlatformContentMedia

    createdMediaIds.push(created.id)

    const updated = (await payload.update({
      collection: 'platformContentMedia',
      id: created.id,
      data: {
        alt: 'After alt',
      },
      user: asStaffPayloadUser(platformUser),
      depth: 0,
      overrideAccess: false,
    })) as PlatformContentMedia

    expect(updated.createdBy).toBe(platformUser.id)
    expect(updated.storagePath).toMatch(/^platform\/[a-f0-9]{10}-.*\.png$/)
  })

  it('allows public reads but blocks clinic, patient, and anonymous writes', async () => {
    const platformUser = await createPlatformUser('access')
    const clinicUser = await createClinicUser('access')
    const patientUser = await createPatientUser('access')

    const created = (await payload.create({
      collection: 'platformContentMedia',
      data: { alt: 'Public readable media' } as Partial<PlatformContentMedia>,
      file: createTinyPngFile(`${slugPrefix}-access.png`),
      user: asStaffPayloadUser(platformUser),
      draft: false,
      overrideAccess: false,
      depth: 0,
    } as Parameters<Payload['create']>[0])) as PlatformContentMedia

    createdMediaIds.push(created.id)

    const publicRead = await payload.findByID({
      collection: 'platformContentMedia',
      id: created.id,
      overrideAccess: false,
      depth: 0,
    })

    expect(publicRead.id).toBe(created.id)

    await expect(
      payload.create({
        collection: 'platformContentMedia',
        data: { alt: 'Clinic create blocked' } as Partial<PlatformContentMedia>,
        file: createTinyPngFile(`${slugPrefix}-clinic-blocked.png`),
        user: asStaffPayloadUser(clinicUser),
        draft: false,
        overrideAccess: false,
        depth: 0,
      } as Parameters<Payload['create']>[0]),
    ).rejects.toThrow()

    await expect(
      payload.update({
        collection: 'platformContentMedia',
        id: created.id,
        data: { alt: 'Patient update blocked' },
        user: { ...patientUser, collection: 'patients' } as NonNullable<Parameters<Payload['update']>[0]['user']>,
        overrideAccess: false,
        depth: 0,
      }),
    ).rejects.toThrow()

    await expect(
      payload.delete({
        collection: 'platformContentMedia',
        id: created.id,
        overrideAccess: false,
      }),
    ).rejects.toThrow()
  })
})
