import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import config from '@payload-config'
import type { ClinicMedia } from '@/payload-types'
import { platformClinicGalleryAppendHandler } from '@/endpoints/platformClinicGallery'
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
})
