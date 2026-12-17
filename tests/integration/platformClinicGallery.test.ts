import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import config from '@payload-config'
import type { ClinicMedia } from '@/payload-types'
import { platformClinicGalleryAppendHandler } from '@/endpoints/platformClinicGallery'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import {
  asPayloadStaffUser,
  cleanupTrackedUsers,
  createPlatformTestUser,
  type PayloadRequestUser,
} from '../fixtures/testUsers'

describe('Platform clinic gallery', () => {
  let payload: Payload
  let staff: PayloadRequestUser
  let clinicId: number
  let mediaId: number
  let doctorId: number | undefined
  let otherDoctorId: number | undefined
  let doctorMediaId: number | undefined
  const keyIds: number[] = []
  const staffIds: Array<number | string> = []
  const suffix = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    staff = asPayloadStaffUser(
      await createPlatformTestUser(payload, { emailPrefix: `gallery-${suffix}`, createdStaffIds: staffIds }),
    )
    const clinic = await payload.create({
      collection: 'clinics',
      overrideAccess: true,
      data: { name: `Gallery test ${suffix}`, slug: `gallery-test-${suffix}` },
    })
    clinicId = clinic.id
    const data = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#778899' } })
      .png()
      .toBuffer()
    const media = (await payload.create({
      collection: 'clinicMedia',
      overrideAccess: true,
      user: staff,
      data: { clinic: clinicId, alt: 'Synthetic clinic image', status: 'draft' },
      file: { name: `test-${suffix}.png`, data, size: data.length, mimetype: 'image/png' },
    } as Parameters<Payload['create']>[0])) as ClinicMedia
    mediaId = media.id
  })

  afterAll(async () => {
    if (clinicId)
      await payload.update({ collection: 'clinics', id: clinicId, data: { profileGallery: [] }, overrideAccess: true })
    if (mediaId) await payload.delete({ collection: 'clinicMedia', id: mediaId, overrideAccess: true, trash: true })
    if (otherDoctorId)
      await payload.update({
        collection: 'doctors',
        id: otherDoctorId,
        data: { profileImage: null },
        overrideAccess: true,
      })
    if (doctorId)
      await payload.update({ collection: 'doctors', id: doctorId, data: { profileImage: null }, overrideAccess: true })
    if (doctorMediaId)
      await payload.delete({ collection: 'doctorMedia', id: doctorMediaId, overrideAccess: true, trash: true })
    if (otherDoctorId)
      await payload.delete({ collection: 'doctors', id: otherDoctorId, overrideAccess: true, trash: true })
    if (doctorId) await payload.delete({ collection: 'doctors', id: doctorId, overrideAccess: true, trash: true })
    for (const id of keyIds) await payload.delete({ collection: 'payload-mcp-api-keys', id, overrideAccess: true })
    if (clinicId) await payload.delete({ collection: 'clinics', id: clinicId, overrideAccess: true })
    await cleanupTrackedUsers(payload, { staffIds })
  })

  const request = async (user: PayloadRequest['user']) => {
    const req = await createLocalReq({ user: user ?? undefined }, payload)
    req.routeParams = { id: String(mediaId) }
    req.headers.set('content-type', 'application/json')
    return platformClinicGalleryAppendHandler(req)
  }

  it('denies anonymous users and adds an owned draft image for platform staff', async () => {
    expect((await request(null)).status).toBe(403)
    const before = await payload.findByID({ collection: 'clinicMedia', id: mediaId, overrideAccess: true })
    expect(before.status).toBe('draft')

    expect((await request(staff)).status).toBe(200)
    const media = await payload.findByID({ collection: 'clinicMedia', id: mediaId, overrideAccess: true })
    const clinic = await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0, overrideAccess: true })
    expect(media.status).toBe('published')
    expect(clinic.profileGallery).toEqual([mediaId])
    expect(clinic.thumbnail).toBe(mediaId)
  })

  it('requires an explicit MCP grant and enforces doctor image ownership and reference protection', async () => {
    const token = randomUUID()
    const ungrantedToken = randomUUID()
    const ungranted = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: {
        user: staff.id,
        label: `gallery-ungranted-${suffix}`,
        enableAPIKey: true,
        apiKey: ungrantedToken,
      },
    })
    keyIds.push(ungranted.id)
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: {
        user: staff.id,
        label: `gallery-${suffix}`,
        enableAPIKey: true,
        apiKey: token,
        ...{
          'payload-mcp-tool': {
            uploadDoctorImage: true,
            readDoctorImage: true,
            updateDoctorImage: true,
            deleteDoctorImage: true,
          },
          doctorMedia: { find: true },
          doctors: { find: true, update: true },
        },
      },
    })
    keyIds.push(key.id)
    const callResult = (apiKey: string, name: string, args: Record<string, unknown>) =>
      sendMcpRequest(payload, apiKey, { method: 'tools/call', params: { name, arguments: args } })
    const call = async (apiKey: string, name: string, args: Record<string, unknown>) => {
      const result = await callResult(apiKey, name, args)
      return result.result?.content?.[0]?.text ?? result.error?.message ?? ''
    }
    const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#99aabb' } })
      .png()
      .toBuffer()
    const doctor = await payload.create({
      collection: 'doctors',
      overrideAccess: true,
      data: {
        firstName: 'Test',
        lastName: 'Doctor',
        fullName: 'Test Doctor',
        active: false,
        gender: 'female',
        clinic: clinicId,
        qualifications: ['Test'],
        languages: ['english'],
        slug: `gallery-doctor-${suffix}`,
      },
    })
    doctorId = doctor.id
    const doctorUpload = {
      doctorId,
      name: `doctor-${suffix}.png`,
      mimeType: 'image/png',
      base64: bytes.toString('base64'),
      alt: 'Synthetic doctor image',
    }
    expect(await call(ungrantedToken, 'uploadDoctorImage', doctorUpload)).not.toContain('"id"')
    const doctorImage = JSON.parse(await call(token, 'uploadDoctorImage', doctorUpload)) as { id: number }
    doctorMediaId = doctorImage.id
    const storedDoctorImage = await payload.findByID({
      collection: 'doctorMedia',
      id: doctorMediaId,
      depth: 0,
      overrideAccess: true,
    })
    expect(storedDoctorImage).toMatchObject({ doctor: doctorId, clinic: clinicId, alt: 'Synthetic doctor image' })
    const metadataToken = randomUUID()
    const metadataKey = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: {
        user: staff.id,
        label: `doctor-metadata-${suffix}`,
        enableAPIKey: true,
        apiKey: metadataToken,
        doctorMedia: { find: true },
      },
    })
    keyIds.push(metadataKey.id)
    expect(metadataKey['payload-mcp-tool']?.readDoctorImage).toBe(false)
    expect(await call(metadataToken, 'findDoctorMedia', { id: doctorMediaId })).toContain('Synthetic doctor image')
    const deniedImage = await callResult(metadataToken, 'readDoctorImage', { id: doctorMediaId })
    expect(deniedImage.error).toBeUndefined()
    expect(deniedImage.result).toEqual({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('Tool readDoctorImage not found') }],
    })
    const doctorImageBytes = JSON.parse(await call(token, 'readDoctorImage', { id: doctorMediaId })) as {
      data: string
      mimeType: string
    }
    expect(doctorImageBytes.mimeType).toBe('image/png')
    const returnedImage = Buffer.from(doctorImageBytes.data, 'base64')
    expect(await sharp(returnedImage).metadata()).toMatchObject({ format: 'png', width: 320, height: 240 })
    expect(await sharp(returnedImage).raw().toBuffer()).toEqual(await sharp(bytes).raw().toBuffer())
    expect(await call(ungrantedToken, 'findDoctorMedia', { limit: 20 })).not.toContain('Synthetic doctor image')
    expect(await call(token, 'findDoctorMedia', { limit: 20 })).toContain('Synthetic doctor image')
    expect(await call(token, 'updateDoctorImage', { id: doctorMediaId, alt: 'Updated doctor image' })).toContain(
      'Updated doctor image',
    )
    const otherDoctor = await payload.create({
      collection: 'doctors',
      overrideAccess: true,
      data: {
        firstName: 'Other',
        lastName: 'Doctor',
        fullName: 'Other Doctor',
        active: false,
        gender: 'female',
        clinic: clinicId,
        qualifications: ['Test'],
        languages: ['english'],
        slug: `gallery-other-doctor-${suffix}`,
      },
    })
    otherDoctorId = otherDoctor.id
    expect(await call(token, 'updateDoctors', { id: otherDoctorId, profileImage: doctorMediaId })).not.toContain(
      'Document updated successfully',
    )
    const unchangedDoctor = await payload.findByID({ collection: 'doctors', id: otherDoctorId, overrideAccess: true })
    expect(unchangedDoctor.profileImage).toBeFalsy()
    expect(await call(token, 'updateDoctors', { id: doctorId, profileImage: doctorMediaId })).toContain(
      'Document updated successfully',
    )
    const doctorText = await call(token, 'findDoctors', { id: doctorId })
    expect(JSON.parse(doctorText.slice(doctorText.indexOf('{')))).toMatchObject({ profileImage: doctorMediaId })
    expect(await call(token, 'deleteDoctorImage', { id: doctorMediaId })).not.toContain('deleted')
    expect(await call(token, 'updateDoctors', { id: doctorId, profileImage: null })).toContain(
      'Document updated successfully',
    )
    expect(await call(token, 'deleteDoctorImage', { id: doctorMediaId })).toContain('deleted')
    doctorMediaId = undefined
    expect(await payload.findByID({ collection: 'doctors', id: doctorId, overrideAccess: true })).toBeTruthy()
  })
})
