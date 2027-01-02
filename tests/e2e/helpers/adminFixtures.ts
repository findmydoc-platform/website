import { expect, type APIRequestContext } from '@playwright/test'
import { createTinyPngFile } from '../../fixtures/mediaFile'
import { buildRichText } from '../../fixtures/richText'
import { getFirstCollectionDoc, getRecordId, type CollectionListResponse, type CreatedDocResponse } from './adminApi'

export { createSessionBoundRequestContext, getFirstCollectionDoc, getRecordId } from './adminApi'

const createUploadFixture = async (
  request: APIRequestContext,
  collectionSlug: 'doctorMedia' | 'clinicMedia',
  data: Record<string, unknown>,
  fileName: string,
) => {
  const response = await request.post(`/api/${collectionSlug}`, {
    multipart: {
      _payload: JSON.stringify(data),
      file: {
        buffer: createTinyPngFile(fileName).data,
        mimeType: 'image/png',
        name: fileName,
      },
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const id = getRecordId(body.doc?.id)
  expect(id).toBeTruthy()
  return id as string | number
}

export const ensureCountryFixture = async (request: APIRequestContext) => {
  const existingCountry = await getFirstCollectionDoc(
    request,
    '/api/countries?depth=0&limit=1&sort=-createdAt&where[isoCode][equals]=TR',
  )
  const existingCountryId = getRecordId(existingCountry?.id)
  if (existingCountryId) {
    return existingCountryId
  }

  const response = await request.post('/api/countries', {
    data: {
      name: 'Türkiye',
      isoCode: 'TR',
      language: 'turkish',
      currency: 'TRY',
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const countryId = getRecordId(body.doc?.id)
  expect(countryId).toBeTruthy()

  return countryId as string | number
}

export const ensureCityFixture = async (request: APIRequestContext) => {
  const countryId = await ensureCountryFixture(request)
  const existingCity = await getFirstCollectionDoc(
    request,
    `/api/cities?depth=0&limit=1&sort=-createdAt&where[country][equals]=${encodeURIComponent(String(countryId))}`,
  )
  const existingCityId = getRecordId(existingCity?.id)
  if (existingCityId) {
    return existingCityId
  }

  const response = await request.post('/api/cities', {
    data: {
      name: 'Istanbul',
      airportcode: 'IST',
      coordinates: [28.9784, 41.0082],
      country: countryId,
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const cityId = getRecordId(body.doc?.id)
  expect(cityId).toBeTruthy()

  return cityId as string | number
}

export const ensureClinicFixture = async (
  request: APIRequestContext,
  options: {
    clinicNamePrefix?: string
    reuseExisting?: boolean
  } = {},
) => {
  const { clinicNamePrefix = 'E2E Clinic', reuseExisting = true } = options

  if (reuseExisting) {
    const existingClinic = await getFirstCollectionDoc(
      request,
      '/api/clinics?depth=0&limit=1&sort=-createdAt&where[status][equals]=approved',
    )
    const existingClinicId = getRecordId(existingClinic?.id)
    const existingClinicName = typeof existingClinic?.name === 'string' ? existingClinic.name : undefined

    if (existingClinicId) {
      return {
        clinicId: existingClinicId,
        clinicName: existingClinicName ?? String(existingClinicId),
      }
    }
  }

  const countryId = await ensureCountryFixture(request)
  const cityId = await ensureCityFixture(request)
  const uniqueSuffix = Date.now()
  const clinicName = `${clinicNamePrefix} ${uniqueSuffix}`

  const response = await request.post('/api/clinics', {
    data: {
      name: clinicName,
      address: {
        street: 'Journey Street',
        houseNumber: '12A',
        zipCode: '34000',
        country: countryId,
        city: cityId,
      },
      contact: {
        phoneNumber: '+90 555 0000000',
        email: `journey-clinic-${uniqueSuffix}@example.com`,
      },
      internalPrimaryContact: {
        firstName: 'Journey',
        lastName: 'Coordinator',
        email: `journey-clinic-${uniqueSuffix}-primary@example.com`,
        role: 'Clinic Management',
      },
      status: 'pending',
      supportedLanguages: ['english'],
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const clinicId = getRecordId(body.doc?.id)
  if (clinicId === undefined) throw new Error('Pending clinic fixture has no ID')
  await prepareClinicApproval(request, clinicId)
  const approved = await request.patch(`/api/clinics/${clinicId}`, { data: { status: 'approved' } })
  expect(approved.ok()).toBeTruthy()

  return {
    clinicId,
    clinicName,
  }
}

export const ensureIncompleteClinicFixture = async (
  request: APIRequestContext,
  options: {
    clinicNamePrefix?: string
  } = {},
) => {
  const uniqueSuffix = Date.now()
  const clinicName = `${options.clinicNamePrefix ?? 'E2E Pending Clinic'} ${uniqueSuffix}`
  const response = await request.post('/api/clinics', {
    data: {
      name: clinicName,
      status: 'pending',
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const clinicId = getRecordId(body.doc?.id)
  expect(clinicId).toBeTruthy()

  return {
    clinicId: clinicId as string | number,
    clinicName,
  }
}

export const ensureRelationshipEligibilityFixtures = async (request: APIRequestContext) => {
  const suffix = Date.now()
  const clinicA = await ensureClinicFixture(request, {
    clinicNamePrefix: `E2E Relationship Clinic A ${suffix}`,
    reuseExisting: false,
  })
  const doctorA = await ensureDoctorFixture(request, { clinicId: clinicA.clinicId })
  const doctorB = await ensureDoctorFixture(request, { clinicId: clinicA.clinicId })
  const ownProfileAlt = `E2E own profile ${suffix}`
  const foreignProfileAlt = `E2E foreign profile ${suffix}`
  await createUploadFixture(
    request,
    'doctorMedia',
    { alt: ownProfileAlt, doctor: doctorA.doctorId },
    `doctor-own-${suffix}.png`,
  )
  await createUploadFixture(
    request,
    'doctorMedia',
    { alt: foreignProfileAlt, doctor: doctorB.doctorId },
    `doctor-foreign-${suffix}.png`,
  )

  const createSpecialty = async (name: string, parentSpecialty?: string | number) => {
    const response = await request.post('/api/medical-specialties', {
      data: {
        name,
        ...(parentSpecialty === undefined ? {} : { parentSpecialty }),
      },
    })
    expect(response.ok()).toBeTruthy()
    const body = (await response.json()) as CreatedDocResponse
    const id = getRecordId(body.doc?.id)
    expect(id).toBeTruthy()
    return id as string | number
  }

  const rootAName = `E2E Root A ${suffix}`
  const rootBName = `E2E Root B ${suffix}`
  const childName = `E2E Child ${suffix}`
  const rootAId = await createSpecialty(rootAName)
  await createSpecialty(rootBName)
  await createSpecialty(childName, rootAId)

  return {
    childName,
    doctorAId: doctorA.doctorId,
    foreignProfileLabel: foreignProfileAlt,
    ownProfileLabel: ownProfileAlt,
    rootAId,
    rootAName,
    rootBName,
  }
}

export const ensureMedicalSpecialtyFixture = async (
  request: APIRequestContext,
  options: {
    specialtyId?: string | number
    namePrefix?: string
    reuseExisting?: boolean
  } = {},
) => {
  const { specialtyId: requestedSpecialtyId, namePrefix = 'E2E Specialty', reuseExisting = true } = options

  if (requestedSpecialtyId !== undefined) {
    const specialtyDoc = await getFirstCollectionDoc(
      request,
      `/api/medical-specialties?depth=0&limit=1&where[id][equals]=${encodeURIComponent(String(requestedSpecialtyId))}`,
    )
    const specialtyId = getRecordId(specialtyDoc?.id)
    const specialtyName = typeof specialtyDoc?.name === 'string' ? specialtyDoc.name : undefined
    expect(specialtyId).toBeTruthy()
    expect(specialtyName).toBeTruthy()

    return {
      specialtyId: specialtyId as string | number,
      specialtyName: specialtyName as string,
    }
  }

  if (reuseExisting) {
    const existingSpecialty = await getFirstCollectionDoc(
      request,
      '/api/medical-specialties?depth=0&limit=1&sort=-createdAt',
    )
    const existingSpecialtyId = getRecordId(existingSpecialty?.id)
    const existingSpecialtyName = typeof existingSpecialty?.name === 'string' ? existingSpecialty.name : undefined

    if (existingSpecialtyId && existingSpecialtyName) {
      return {
        specialtyId: existingSpecialtyId,
        specialtyName: existingSpecialtyName,
      }
    }
  }

  const specialtyName = `${namePrefix} ${Date.now()}`
  const response = await request.post('/api/medical-specialties', {
    data: {
      name: specialtyName,
      description: 'Created during Playwright admin journey setup',
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const specialtyId = getRecordId(body.doc?.id)
  expect(specialtyId).toBeTruthy()

  return {
    specialtyId: specialtyId as string | number,
    specialtyName,
  }
}

export const ensureTreatmentFixture = async (
  request: APIRequestContext,
  options: {
    medicalSpecialtyId?: string | number
    namePrefix?: string
    reuseExisting?: boolean
  } = {},
) => {
  const { medicalSpecialtyId, namePrefix = 'E2E Treatment', reuseExisting = true } = options

  if (reuseExisting) {
    const existingTreatment = await getFirstCollectionDoc(request, '/api/treatments?depth=0&limit=1&sort=-createdAt')
    const existingTreatmentId = getRecordId(existingTreatment?.id)
    const existingTreatmentName = typeof existingTreatment?.name === 'string' ? existingTreatment.name : undefined

    if (existingTreatmentId && existingTreatmentName) {
      return {
        medicalSpecialtyId:
          getRecordId(existingTreatment?.medicalSpecialty) ??
          medicalSpecialtyId ??
          (await ensureMedicalSpecialtyFixture(request)).specialtyId,
        treatmentId: existingTreatmentId,
        treatmentName: existingTreatmentName,
      }
    }
  }

  const specialtyFixture = await ensureMedicalSpecialtyFixture(request, {
    specialtyId: medicalSpecialtyId,
    reuseExisting: medicalSpecialtyId === undefined,
  })
  const treatmentName = `${namePrefix} ${Date.now()}`

  const response = await request.post('/api/treatments', {
    data: {
      description: buildRichText('Created during Playwright admin journey setup'),
      medicalSpecialty: specialtyFixture.specialtyId,
      name: treatmentName,
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const treatmentId = getRecordId(body.doc?.id)
  expect(treatmentId).toBeTruthy()

  return {
    medicalSpecialtyId: specialtyFixture.specialtyId,
    treatmentId: treatmentId as string | number,
    treatmentName,
  }
}

export const ensureDoctorFixture = async (
  request: APIRequestContext,
  options: {
    clinicId?: string | number
  } = {},
) => {
  const clinicId = options.clinicId ?? (await ensureClinicFixture(request)).clinicId
  const uniqueSuffix = Date.now()
  const firstName = `E2E-Doctor-${uniqueSuffix}`
  const lastName = 'Journey'

  const response = await request.post('/api/doctors', {
    data: {
      firstName,
      lastName,
      gender: 'male',
      clinic: clinicId,
      qualifications: ['E2E Qualification'],
      languages: ['english'],
    },
  })
  expect(response.ok()).toBeTruthy()

  const body = (await response.json()) as CreatedDocResponse
  const doctorId = getRecordId(body.doc?.id)
  expect(doctorId).toBeTruthy()

  return {
    doctorId: doctorId as string | number,
    doctorFullName: `${firstName} ${lastName}`,
  }
}

export async function prepareClinicApproval(request: APIRequestContext, clinicId: string | number) {
  const weekday = { isClosed: false, opensAt: '09:00', closesAt: '17:00' }
  const schedule = await request.patch(`/api/clinics/${clinicId}`, {
    data: {
      openingHours: {
        monday: weekday,
        tuesday: weekday,
        wednesday: weekday,
        thursday: weekday,
        friday: weekday,
        saturday: { isClosed: true },
        sunday: { isClosed: true },
      },
    },
  })
  expect(schedule.ok()).toBeTruthy()

  const mediaId = await createUploadFixture(
    request,
    'clinicMedia',
    { clinic: clinicId, alt: 'Clinic entrance' },
    `approval-${clinicId}.png`,
  )
  const gallery = await request.post(`/api/clinicMedia/${mediaId}/profile-gallery`, { data: {} })
  expect(gallery.ok()).toBeTruthy()

  const { doctorId } = await ensureDoctorFixture(request, { clinicId })
  const { treatmentId } = await ensureTreatmentFixture(request, { reuseExisting: false, namePrefix: 'E2E Approval' })
  const offer = await request.post('/api/clinictreatments', {
    data: { clinic: clinicId, treatment: treatmentId, active: false, price: 250 },
  })
  expect(offer.ok()).toBeTruthy()
  const offerId = getRecordId(((await offer.json()) as CreatedDocResponse).doc?.id)
  if (offerId === undefined) throw new Error('Clinic offer fixture has no ID')
  const assignment = await request.post('/api/doctortreatments', {
    data: { doctor: doctorId, treatment: treatmentId, specializationLevel: 'specialist' },
  })
  expect(assignment.ok()).toBeTruthy()
  for (const path of [`/api/doctors/${doctorId}`, `/api/clinictreatments/${offerId}`]) {
    const activated = await request.patch(path, { data: { active: true } })
    expect(activated.ok()).toBeTruthy()
  }
}

export const ensureApprovedClinicStaffAccess = async (
  request: APIRequestContext,
  options: {
    clinicId?: string | number
    email: string
  },
) => {
  const clinic = options.clinicId
    ? { clinicId: options.clinicId }
    : await ensureClinicFixture(request, { reuseExisting: true })
  const clinicStaffResponse = await request.get(
    `/api/clinicStaff?depth=0&limit=1&where[email][equals]=${encodeURIComponent(options.email)}`,
  )
  expect(clinicStaffResponse.ok()).toBeTruthy()

  const clinicStaffBody = (await clinicStaffResponse.json()) as CollectionListResponse
  const clinicStaff = clinicStaffBody.docs?.[0]
  const clinicStaffId = getRecordId(clinicStaff?.id)
  expect(clinicStaffId).toBeTruthy()

  const currentClinicId = getRecordId(clinicStaff?.clinic)
  const currentStatus = typeof clinicStaff?.status === 'string' ? clinicStaff.status : undefined

  if (currentClinicId !== clinic.clinicId || currentStatus !== 'approved') {
    const patchResponse = await request.patch(`/api/clinicStaff/${clinicStaffId}`, {
      data: {
        clinic: clinic.clinicId,
        status: 'approved',
      },
    })
    expect(patchResponse.ok()).toBeTruthy()
  }

  return {
    clinicId: clinic.clinicId,
    clinicStaffId: clinicStaffId as string | number,
  }
}
