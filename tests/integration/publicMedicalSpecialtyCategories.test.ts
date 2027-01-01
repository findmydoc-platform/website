import { NextRequest } from 'next/server'
import { getPayload, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { POST as registerClinic } from '@/app/api/auth/register/clinic/route'
import { getClinicRegistrationTreatmentCategories } from '@/utilities/clinicRegistration/treatmentCategories'
import { getLandingMedicalSpecialtyCategories } from '@/utilities/landing/medicalSpecialtyCategories'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { createPlatformTestUser } from '../fixtures/platformTestUser'

describe('public medical specialty categories', () => {
  let payload: Payload
  const staffIds: number[] = []
  const mediaIds: number[] = []
  const specialtyIds: number[] = []
  let rootId: number
  let childId: number

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, { emailPrefix: 'public-specialty-categories' })
    staffIds.push(staff.id)
    const image = await payload.create({
      overrideAccess: true,
      collection: 'platformContentMedia',
      data: { alt: 'Test card', createdBy: staff.id, storagePath: '' },
      file: createTinyPngFile('test-specialty.png'),
      depth: 0,
    })
    mediaIds.push(image.id)
    const root = await payload.create({
      overrideAccess: true,
      collection: 'medical-specialties',
      data: { name: 'Test field', displayName: 'Testbereich', iconKey: 'dental' },
      locale: 'de',
      depth: 0,
    })
    rootId = root.id
    specialtyIds.push(rootId)
    const child = await payload.create({
      overrideAccess: true,
      collection: 'medical-specialties',
      data: {
        name: 'Test procedure',
        displayName: 'Testverfahren',
        iconKey: 'dental',
        parentSpecialty: rootId,
        featureImage: image.id,
      },
      locale: 'de',
      depth: 0,
    })
    childId = child.id
    specialtyIds.push(childId)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    await cleanupTrackedDocs(payload, [
      { collection: 'medical-specialties', ids: specialtyIds },
      { collection: 'platformContentMedia', ids: mediaIds },
      { collection: 'platformStaff', ids: staffIds },
    ])
  })

  it('loads landing cards with only public specialty and image reads', async () => {
    const reads = vi.spyOn(payload, 'find')
    const result = await getLandingMedicalSpecialtyCategories(payload, 'de')

    expect(result.categories).toContainEqual({ value: String(rootId), label: 'Testbereich' })
    expect(result.items.find(({ id }) => id === String(childId))).toMatchObject({
      title: 'Testverfahren',
      href: `/listing-comparison?specialty=${childId}`,
      image: { src: expect.stringMatching(/^\/api\/platformContentMedia\/file\/.+\?prefix=platform&v=.+/), alt: '' },
    })
    expect(reads.mock.calls.map(([args]) => args.collection)).toEqual(['medical-specialties', 'platformContentMedia'])
    for (const [args] of reads.mock.calls) {
      expect(args).toMatchObject({ overrideAccess: false, locale: 'de', fallbackLocale: false })
    }
  })

  it('offers top-level registration choices without reading clinical data or images', async () => {
    const reads = vi.spyOn(payload, 'find')
    const choices = await getClinicRegistrationTreatmentCategories(payload, 'en')

    expect(choices).toContainEqual({ id: String(rootId), label: 'Test field', iconKey: 'dental' })
    expect(choices.map(({ id }) => id)).not.toContain(String(childId))
    expect(reads.mock.calls.map(([args]) => args.collection)).toEqual(['medical-specialties'])
  })

  it('rejects an unknown specialty outside the database ID range without reading clinical data', async () => {
    const reads = vi.spyOn(payload, 'find')
    const response = await registerClinic(
      new NextRequest('http://localhost:3000/api/auth/register/clinic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicName: 'Test clinic',
          clinicWebsite: 'test-clinic.example',
          contactFirstName: 'Test',
          contactLastName: 'Contact',
          contactEmail: 'contact@example.com',
          contactRole: 'Clinic Management',
          medicalSpecialties: [rootId, Number.MAX_SAFE_INTEGER],
        }),
      }),
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ error: 'Invalid medicalSpecialties' })
    expect(reads.mock.calls.map(([args]) => args.collection)).toEqual(['medical-specialties'])
  })

  it('keeps the English card and uses a placeholder after its image is trashed', async () => {
    const target = { collection: 'platformContentMedia', id: mediaIds[0]!, depth: 0, overrideAccess: true } as const
    await payload.update({ ...target, data: { deletedAt: new Date().toISOString() } })
    try {
      const result = await getLandingMedicalSpecialtyCategories(payload, 'en')
      expect(result.items.find(({ id }) => id === String(childId))).toMatchObject({
        title: 'Test procedure',
        href: `/en/listing-comparison?specialty=${childId}`,
        image: { src: '/images/placeholders/clinic-placeholder.webp', alt: '' },
      })
    } finally {
      await payload.update({ ...target, trash: true, data: { deletedAt: null } })
    }
  })
})
