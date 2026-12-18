import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { cleanupTrackedDocs, clearTrackedDoctorImageReferences } from '../fixtures/cleanupTrackedDocs'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import type { DoctorMedia } from '@/payload-types'
import { postMcpBody, sendMcpRequest } from '../fixtures/mcpRequest'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP doctor images', () => {
  let payload: Payload
  let staffId: number
  let clinicId: number
  let doctorId: number
  const clinicIds: number[] = []
  const doctorIds: number[] = []
  const mediaIds: number[] = []
  const keyIds: number[] = []
  const staffIds: Array<number | string> = []
  const suffix = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-doctor-images',
      createdStaffIds: staffIds,
    })
    staffId = staff.id
    await ensureBaseline(payload)
    const {
      docs: [city],
    } = await payload.find({ collection: 'cities', depth: 0, limit: 1 })
    if (!city) throw new Error('Expected a baseline city')
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: 'Image Test Clinic',
        slug: suffix,
        status: 'approved',
        address: { country: city.country, city: city.id, street: 'Main St', houseNumber: '1', zipCode: '12345' },
        internalPrimaryContact: {
          firstName: 'Test',
          lastName: 'Contact',
          email: 'doctor-images@example.test',
          role: 'Clinic Management',
        },
        supportedLanguages: ['english'],
      },
    })
    clinicId = clinic.id
    clinicIds.push(clinicId)
    doctorId = await createDoctor(clinicId, 'Ada')
  }, 60_000)

  afterAll(async () => {
    if (!payload) return
    await clearTrackedDoctorImageReferences(payload, mediaIds)
    await cleanupTrackedDocs(payload, [
      { collection: 'doctorMedia', ids: mediaIds },
      { collection: 'doctors', ids: doctorIds },
      { collection: 'clinics', ids: clinicIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
  })

  async function createDoctor(clinicId: number, firstName: string) {
    const doctor = await payload.create({
      collection: 'doctors',
      data: {
        clinic: clinicId,
        firstName,
        lastName: 'Example',
        fullName: `${firstName} Example`,
        active: false,
        gender: 'female',
        qualifications: ['Example qualification'],
        languages: ['english'],
        slug: randomUUID(),
      },
    })
    doctorIds.push(doctor.id)
    return doctor.id
  }

  async function createKey(doctorImages: Record<string, boolean>) {
    const token = randomUUID()
    const data = { user: staffId, enableAPIKey: true, apiKey: token, doctorImages }
    const key = await payload.create({ collection: 'payload-mcp-api-keys', overrideAccess: true, data })
    keyIds.push(key.id)
    return token
  }

  function call(token: string, name: string, args: Record<string, unknown>) {
    return sendMcpRequest(payload, token, { method: 'tools/call', params: { name, arguments: args } })
  }

  it('previews file exposure for an inactive doctor before an upload', async () => {
    const token = await createKey({ read: true })
    const tools = (await sendMcpRequest(payload, token, { method: 'tools/list' })).result?.tools
    expect(tools?.map(({ name }) => name)).toEqual(['readClinicDoctors'])
    const doctorRead = tools?.find(({ name }) => name === 'readClinicDoctors')
    expect(doctorRead?.inputSchema.properties?.action?.enum).toContain('listImages')
    expect(await call(token, 'readClinicDoctors', { action: 'listImages', clinicId, doctorId })).toMatchObject({
      result: {
        structuredContent: {
          clinicId,
          doctorId,
          clinicName: 'Image Test Clinic',
          fullName: 'Ada Example',
          active: false,
          isPubliclyVisible: false,
          imageFilesCanBePublic: true,
          profileImageId: null,
          images: [],
          revision: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      },
    })
  })

  async function listImages(token: string, target: { clinicId: number; doctorId: number }, locale: 'de' | 'en' = 'en') {
    const { result } = await call(token, 'readClinicDoctors', { ...target, action: 'listImages', locale })
    const data = result?.structuredContent
    expect(result?.isError).not.toBe(true)
    if (typeof data?.revision !== 'string' || !Array.isArray(data.images)) {
      throw new Error('Expected an image preview with a revision and an image list')
    }
    return { ...data, revision: data.revision, images: data.images as Array<{ mediaId: number; revision: string }> }
  }

  async function imageInput() {
    const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#99aabb' } })
      .png()
      .toBuffer()
    return { name: 'portrait.png', mimeType: 'image/png', base64: bytes.toString('base64'), alt: 'Test portrait' }
  }

  async function uploadImage(
    token: string,
    target: { clinicId: number; doctorId: number },
    revision: string,
    fixture?: Awaited<ReturnType<typeof imageInput>>,
  ) {
    const { result } = await call(token, 'uploadDoctorImage', {
      ...target,
      ...(fixture ?? (await imageInput())),
      expectedRevision: revision,
    })
    expect(result).toMatchObject({
      structuredContent: { ...target, image: { mediaId: expect.any(Number), mimeType: 'image/png' } },
    })
    const image = result?.structuredContent?.image
    if (!image || typeof image !== 'object' || !('mediaId' in image) || typeof image.mediaId !== 'number') {
      throw new Error('Expected the uploaded image ID')
    }
    mediaIds.push(image.mediaId)
    return image.mediaId
  }

  it('uploads with current preview state and retrieves bytes only with the file grant and matching owners', async () => {
    const editor = await createKey({ read: true, upload: true })
    const metadata = await createKey({ read: true })
    const fileReader = await createKey({ readFile: true })
    const target = { clinicId, doctorId: await createDoctor(clinicId, 'Berta') }
    const before = await listImages(editor, target)
    const input = { ...target, ...(await imageInput()), expectedRevision: before.revision }
    expect(await call(metadata, 'uploadDoctorImage', input)).toMatchObject({ result: { isError: true } })
    for (const invalid of [
      { mimeType: 'text/plain' },
      { base64: Buffer.from('Plain text').toString('base64') },
      { base64: Buffer.alloc(3_100_001).toString('base64') },
      { expectedRevision: undefined },
    ]) {
      expect(await call(editor, 'uploadDoctorImage', { ...input, ...invalid })).toMatchObject({
        result: { isError: true, structuredContent: { code: 'invalid_input' } },
      })
    }
    const mediaId = await uploadImage(editor, target, before.revision)
    const after = await listImages(metadata, target)
    expect(after.images).toEqual([
      {
        mediaId,
        alt: 'Test portrait',
        width: 320,
        height: 240,
        mimeType: 'image/png',
        localizedAlt: null,
        revision: expect.any(String),
      },
    ])
    expect(after).toMatchObject({ profileImageId: null })

    const readImage = { ...target, action: 'readImage', mediaId }
    expect(await call(metadata, 'readClinicDoctors', readImage)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })
    const files = (await sendMcpRequest(payload, fileReader, { method: 'tools/list' })).result?.tools
    expect(files?.find(({ name }) => name === 'readClinicDoctors')?.inputSchema.properties?.action?.enum).toContain(
      'readImage',
    )
    expect(files?.find(({ name }) => name === 'readClinicDoctors')?.inputSchema.properties?.action?.enum).not.toContain(
      'listImages',
    )
    const { result } = await call(fileReader, 'readClinicDoctors', readImage)
    expect(result).toMatchObject({ structuredContent: { ...target, mediaId, mimeType: 'image/png' } })
    expect(result?.structuredContent).not.toHaveProperty('data')
    expect(result?.content).toEqual([{ type: 'image', data: expect.any(String), mimeType: 'image/png' }])
    const data = result?.content?.[0]?.data
    if (typeof data !== 'string') throw new Error('Expected Base64-encoded image bytes')
    expect(await sharp(Buffer.from(data, 'base64')).raw().toBuffer()).toEqual(
      await sharp(Buffer.from(input.base64, 'base64')).raw().toBuffer(),
    )
    const sameClinicDoctor = await createDoctor(clinicId, 'Bella')
    const secondClinic = await payload.create({
      collection: 'clinics',
      data: { name: 'Second test clinic', slug: randomUUID() },
    })
    clinicIds.push(secondClinic.id)
    const otherClinicDoctor = await createDoctor(secondClinic.id, 'Clara')
    for (const wrongOwner of [
      { clinicId, doctorId: sameClinicDoctor },
      { clinicId: secondClinic.id, doctorId: target.doctorId },
      { clinicId: secondClinic.id, doctorId: otherClinicDoctor },
    ]) {
      expect(await call(fileReader, 'readClinicDoctors', { ...readImage, ...wrongOwner })).toMatchObject({
        result: { isError: true, structuredContent: { code: 'invalid_input' } },
      })
    }
  })

  function uncompressedPortrait(width: number) {
    return sharp({ create: { width, height: 1006, channels: 3, background: '#537292' } })
      .png({ compressionLevel: 0 })
      .toBuffer()
  }

  it('retrieves a near-limit MCP upload as one image in a bounded wire response', async () => {
    const token = await createKey({ read: true, upload: true, readFile: true })
    const target = { clinicId, doctorId: await createDoctor(clinicId, 'Hanna') }
    const before = await listImages(token, target)
    const bytes = await uncompressedPortrait(1024)
    const uploadLimit = 3_100_000
    expect(bytes.byteLength).toBeGreaterThan(uploadLimit - 16_384)
    expect(bytes.byteLength).toBeLessThanOrEqual(uploadLimit)
    const mediaId = await uploadImage(token, target, before.revision, {
      name: 'portrait-near-limit.png',
      mimeType: 'image/png',
      base64: bytes.toString('base64'),
      alt: 'Near-limit portrait',
    })
    const response = await postMcpBody(payload, token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'readClinicDoctors',
        arguments: { ...target, action: 'readImage', mediaId },
      },
    })
    expect(response.status).toBe(200)
    const body = await response.text()
    expect(Buffer.byteLength(body)).toBeGreaterThan(4_000_000)
    expect(Buffer.byteLength(body)).toBeLessThan(4_500_000)
    const event = body.split('\n').find((line) => line.startsWith('data:'))
    const { result }: Awaited<ReturnType<typeof sendMcpRequest>> = JSON.parse(event ? event.slice(5) : body)
    expect(result?.structuredContent).toEqual({ ...target, mediaId, mimeType: 'image/png' })
    expect(result?.content).toEqual([{ type: 'image', data: expect.any(String), mimeType: 'image/png' }])
    const data = result?.content?.[0]?.data
    if (!data) throw new Error('Expected the original image bytes')
    expect(Buffer.from(data, 'base64').equals(bytes)).toBe(true)
  })

  it('reports the response limit for a larger native image', async () => {
    const token = await createKey({ readFile: true })
    const target = { clinicId, doctorId: await createDoctor(clinicId, 'Ingrid') }
    const bytes = await uncompressedPortrait(1080)
    expect(bytes.byteLength).toBeGreaterThan(3_150_000)
    const media = (await payload.create({
      collection: 'doctorMedia',
      data: { clinic: clinicId, doctor: target.doctorId, alt: 'Larger native portrait' },
      file: { name: 'native-portrait.png', data: bytes, size: bytes.byteLength, mimetype: 'image/png' },
    } as Parameters<Payload['create']>[0])) as DoctorMedia
    mediaIds.push(media.id)
    expect(await call(token, 'readClinicDoctors', { ...target, action: 'readImage', mediaId: media.id })).toMatchObject(
      {
        result: { isError: true, structuredContent: { code: 'image_too_large' } },
      },
    )
  })

  it('requires a new upload preview after the clinic becomes public', async () => {
    const token = await createKey({ read: true, upload: true })
    const original = await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0 })
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: 'Initially private image clinic',
        slug: randomUUID(),
        status: 'pending',
        address: original.address,
        internalPrimaryContact: original.internalPrimaryContact,
        supportedLanguages: ['english'],
      },
    })
    clinicIds.push(clinic.id)
    const target = { clinicId: clinic.id, doctorId: await createDoctor(clinic.id, 'Dora') }
    const preview = await listImages(token, target)
    expect(preview).toMatchObject({ imageFilesCanBePublic: false })
    await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'approved' } })
    expect(
      await call(token, 'uploadDoctorImage', {
        ...target,
        ...(await imageInput()),
        expectedRevision: preview.revision,
      }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'conflict' } } })
    const current = await listImages(token, target)
    expect(current).toMatchObject({ active: false, imageFilesCanBePublic: true, images: [] })
    await uploadImage(token, target, current.revision)
  })

  it('uses the current profile image selection and allows independent localized alt corrections', async () => {
    const selector = await createKey({ read: true, upload: true, select: true })
    const altEditor = await createKey({ read: true, editAlt: true })
    const target = { clinicId, doctorId: await createDoctor(clinicId, 'Elsa') }
    const empty = await listImages(selector, target)
    const mediaId = await uploadImage(selector, target, empty.revision)
    const initial = await listImages(selector, target)
    const selection = {
      ...target,
      action: 'setProfileImage',
      mediaId,
      expectedRevision: initial.revision,
      expectedMediaRevision: initial.images[0]?.revision,
    }
    const correction = {
      ...target,
      action: 'updateImageAlt',
      mediaId,
      locale: 'de',
      alt: 'Porträt in deutscher Sprache',
    }
    expect(await call(altEditor, 'manageDoctorProfile', selection)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })
    expect(await call(selector, 'manageDoctorProfile', correction)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })

    const otherTarget = { clinicId, doctorId: await createDoctor(clinicId, 'Frieda') }
    const otherPreview = await listImages(selector, otherTarget)
    expect(
      await call(selector, 'manageDoctorProfile', {
        ...selection,
        ...otherTarget,
        expectedRevision: otherPreview.revision,
      }),
    ).toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    expect(await call(selector, 'manageDoctorProfile', selection)).toMatchObject({
      result: { structuredContent: { ...target, profileImageId: mediaId } },
    })
    expect(await call(selector, 'manageDoctorProfile', { ...selection, mediaId: null })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    expect(await call(altEditor, 'manageDoctorProfile', { ...correction, ...otherTarget })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    expect(await call(altEditor, 'manageDoctorProfile', correction)).toMatchObject({
      result: { structuredContent: { ...target, mediaId, locale: 'de', localizedAlt: correction.alt } },
    })
    const german = await listImages(selector, target, 'de')
    expect(german).toMatchObject({
      profileImageId: mediaId,
      images: [{ mediaId, alt: 'Test portrait', localizedAlt: correction.alt }],
    })
    expect(await listImages(selector, target)).toMatchObject({
      profileImageId: mediaId,
      images: [{ mediaId, alt: 'Test portrait', localizedAlt: null }],
    })
    expect(
      await call(selector, 'manageDoctorProfile', { ...selection, mediaId: null, expectedRevision: german.revision }),
    ).toMatchObject({ result: { structuredContent: { ...target, profileImageId: null } } })
    expect(await listImages(selector, target)).toMatchObject({ profileImageId: null, images: [{ mediaId }] })
  })

  it('rejects a stale image selection when the target image changes independently', async () => {
    const editor = await createKey({ read: true, upload: true, select: true, editAlt: true })
    const target = { clinicId, doctorId: await createDoctor(clinicId, 'Ida') }
    const before = await listImages(editor, target)
    const mediaId = await uploadImage(editor, target, before.revision)
    const initial = await listImages(editor, target)
    const original = initial.images.find((image) => image.mediaId === mediaId)
    if (!original) throw new Error('Expected the image in the preview')
    await call(editor, 'manageDoctorProfile', {
      ...target,
      action: 'updateImageAlt',
      mediaId,
      locale: 'de',
      alt: 'Aktuelles Porträt',
    })
    const selection = {
      ...target,
      action: 'setProfileImage',
      mediaId,
      expectedRevision: initial.revision,
      expectedMediaRevision: original.revision,
    }
    expect(await call(editor, 'manageDoctorProfile', selection)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    const current = await listImages(editor, target)
    expect(current).toMatchObject({ profileImageId: null })
    expect(
      await call(editor, 'manageDoctorProfile', { ...selection, expectedMediaRevision: current.images[0]?.revision }),
    ).toMatchObject({
      result: { structuredContent: { ...target, profileImageId: mediaId } },
    })
  })

  it('deletes only an unreferenced file with the delete grant and current matching revisions', async () => {
    const editor = await createKey({ read: true, upload: true, select: true, editAlt: true })
    const deleter = await createKey({ delete: true })
    const target = { clinicId, doctorId: await createDoctor(clinicId, 'Greta') }
    const before = await listImages(editor, target)
    const mediaId = await uploadImage(editor, target, before.revision)
    const uploaded = await listImages(editor, target)
    const selection = {
      ...target,
      action: 'setProfileImage',
      mediaId,
      expectedRevision: uploaded.revision,
      expectedMediaRevision: uploaded.images[0]?.revision,
    }
    expect(await call(editor, 'manageDoctorProfile', selection)).toMatchObject({
      result: { structuredContent: { ...target, profileImageId: mediaId } },
    })
    const withSelection = await listImages(editor, target)
    const imageRevision = (preview: typeof withSelection) => {
      const current = preview.images.find((image) => image.mediaId === mediaId)
      if (!current) throw new Error('Expected the image in the preview')
      return current.revision
    }
    const deletion = {
      ...target,
      mediaId,
      expectedRevision: withSelection.revision,
      expectedMediaRevision: imageRevision(withSelection),
    }
    expect(await call(editor, 'deleteDoctorImage', deletion)).toMatchObject({ result: { isError: true } })
    expect(await call(deleter, 'deleteDoctorImage', deletion)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    expect(
      await call(editor, 'manageDoctorProfile', {
        ...selection,
        mediaId: null,
        expectedRevision: withSelection.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { ...target, profileImageId: null } } })
    const unlinked = await listImages(editor, target)
    expect(unlinked).toMatchObject({ profileImageId: null, images: [{ mediaId }] })
    const withCurrentSelection = { ...deletion, expectedRevision: unlinked.revision }
    expect(await call(editor, 'deleteDoctorImage', withCurrentSelection)).toMatchObject({
      result: { isError: true },
    })
    expect(
      await call(editor, 'manageDoctorProfile', {
        ...target,
        action: 'updateImageAlt',
        mediaId,
        locale: 'en',
        alt: 'Revised photo description',
      }),
    ).toMatchObject({ result: { structuredContent: { mediaId } } })
    expect(await call(deleter, 'deleteDoctorImage', withCurrentSelection)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    const final = await listImages(editor, target)
    expect(
      await call(deleter, 'deleteDoctorImage', {
        ...withCurrentSelection,
        expectedMediaRevision: imageRevision(final),
      }),
    ).toMatchObject({ result: { structuredContent: { ...target, mediaId, deleted: true } } })
    expect(await listImages(editor, target)).toMatchObject({ ...target, profileImageId: null, images: [] })
  })
})
