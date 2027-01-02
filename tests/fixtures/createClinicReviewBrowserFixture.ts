import { randomUUID } from 'node:crypto'
import { createLocalReq, type Payload } from 'payload'

import type { ReviewResponse } from '@/payload-types'
import { reviewModerationPostHandler } from '@/collections/reviews/endpoints'
import { buildRichText } from './richText'
import { createTinyPngFile } from './mediaFile'
import {
  asClinicScopedPayloadUser,
  asPayloadStaffUser,
  createClinicTestUser,
  createPatientTestUser,
  createPlatformTestUser,
} from './testUsers'

export async function createClinicReviewBrowserFixture(payload: Payload) {
  const country = await payload.create({
    collection: 'countries',
    data: { name: 'Germany', isoCode: 'DE', language: 'German', currency: 'EUR' },
  })
  const city = await payload.create({
    collection: 'cities',
    data: { name: 'Berlin', coordinates: [13.405, 52.52], country: country.id },
  })
  const clinic = await payload.create({
    collection: 'clinics',
    data: {
      name: 'Berlin Diagnostics',
      slug: 'review-browser-clinic',
      address: { street: 'Teststrasse', houseNumber: '1', zipCode: '10115', country: country.id, city: city.id },
      contact: { phoneNumber: '+49301234456', email: 'clinic@example.test' },
      internalPrimaryContact: {
        firstName: 'Ada',
        lastName: 'Miller',
        email: 'staff@example.test',
        role: 'Medical Director',
      },
      supportedLanguages: ['german', 'english'],
      status: 'pending',
    },
  })
  const image = await payload.create({
    collection: 'clinicMedia',
    file: createTinyPngFile('review-clinic.png'),
    data: { clinic: clinic.id, alt: 'Reception', status: 'published', storagePath: '' },
  })
  const medicalSpecialty = await payload.create({
    collection: 'medical-specialties',
    data: { name: 'Diagnostics', displayName: 'Diagnostik', iconKey: 'fallback' },
    locale: 'de',
  })
  async function addPair(name: string, de: string, firstName: string, lastName: string) {
    const treatment = await payload.create({
      collection: 'treatments',
      data: { name, displayName: de, description: buildRichText(name), medicalSpecialty: medicalSpecialty.id },
      locale: 'de',
    })
    await payload.update({ collection: 'treatments', id: treatment.id, data: { displayName: name }, locale: 'en' })
    const doctor = await payload.create({
      collection: 'doctors',
      data: {
        clinic: clinic.id,
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`,
        slug: lastName.toLowerCase(),
        gender: 'female',
        title: 'dr',
        languages: ['german'],
        qualifications: ['MD'],
        active: false,
      },
    })
    const offer = await payload.create({
      collection: 'clinictreatments',
      data: { clinic: clinic.id, treatment: treatment.id, active: false, price: 100 },
    })
    await payload.create({
      collection: 'doctortreatments',
      data: { doctor: doctor.id, treatment: treatment.id, specializationLevel: 'specialist' },
    })
    await payload.update({ collection: 'doctors', id: doctor.id, data: { active: true } })
    await payload.update({ collection: 'clinictreatments', id: offer.id, data: { active: true } })
    return { doctor, treatment }
  }

  const { doctor, treatment } = await addPair('Ultrasound', 'Ultraschall', 'Fiona', 'Beck')
  const earlier = await addPair(
    'Cardiac magnetic resonance imaging',
    'Magnetresonanztomographie des Herzens',
    'Ada',
    'Fraser',
  )
  const open = { isClosed: false, opensAt: '08:00', closesAt: '17:00' }
  const closed = { isClosed: true }
  await payload.update({
    collection: 'clinics',
    id: clinic.id,
    data: {
      status: 'approved',
      profileGallery: [image.id],
      openingHours: {
        monday: open,
        tuesday: open,
        wednesday: open,
        thursday: open,
        friday: open,
        saturday: closed,
        sunday: closed,
      },
    },
  })

  const [author, otherAuthor, moderator, clinicStaff] = await Promise.all([
    createPatientTestUser(payload, { emailPrefix: 'review-browser-author' }),
    createPatientTestUser(payload, { emailPrefix: 'review-browser-placeholder' }),
    createPlatformTestUser(payload, { emailPrefix: 'review-browser-moderator' }),
    createClinicTestUser(payload, { emailPrefix: 'review-browser-clinic-staff' }),
  ])
  const reviewFixture = {
    clinic: clinic.id,
    doctor: doctor.id,
    treatment: treatment.id,
    starRating: 5,
    status: 'approved' as const,
    authorVisibility: 'anonymous' as const,
    publicMeasure: 'none' as const,
    withdrawalState: 'active' as const,
  }
  const originalReview = 'Die Praxis beantwortete meine Fragen zum Termin.'
  const originalResponse = 'Thank you for sharing your experience with us.'
  const hiddenReview = 'This original review text must remain private.'
  const review = await payload.create({
    collection: 'reviews',
    data: { ...reviewFixture, patient: author.id, comment: originalReview, reviewDate: '2026-07-28T10:00:00Z' },
  })
  const hidden = await payload.create({
    collection: 'reviews',
    data: { ...reviewFixture, patient: otherAuthor.id, comment: hiddenReview, reviewDate: '2026-07-26T10:00:00Z' },
  })
  const olderReview = 'The follow-up visit took 20 minutes.'
  for (let index = 0; index < 17; index++) {
    const patient = await createPatientTestUser(payload, { emailPrefix: 'review-directory-' + index })
    await payload.create({
      collection: 'reviews',
      data: {
        ...reviewFixture,
        patient: patient.id,
        reviewDate: new Date(Date.UTC(2026, 6, 24 - index)).toISOString(),
        comment: index === 16 ? olderReview : 'Routine visit number ' + (index + 1),
        ...(index === 16 ? { doctor: earlier.doctor.id, treatment: earlier.treatment.id, starRating: 3 } : {}),
      },
    })
  }
  const platformUser = asPayloadStaffUser(moderator)
  const clinicUser = await asClinicScopedPayloadUser(payload, clinicStaff, clinic.id)
  const response = await payload.create({
    collection: 'reviewResponses',
    data: { review: review.id, pendingResponse: { body: originalResponse } } as ReviewResponse,
    user: clinicUser,
    overrideAccess: false,
  })
  await payload.update({
    collection: 'reviewResponses',
    id: response.id,
    data: { moderationStatus: 'approved' },
    user: platformUser,
    overrideAccess: false,
  })
  const req = await createLocalReq({ user: platformUser }, payload)
  req.routeParams = { id: hidden.id }
  req.json = async () => ({ measure: 'placeholder', reason: 'Browser fixture for a public placeholder.' })
  const moderation = await reviewModerationPostHandler(req)
  if (!moderation.ok) throw new Error('Could not prepare the moderated review browser fixture.')

  async function patientIdentity(emailPrefix: string) {
    const supabaseUserId = randomUUID()
    const patient = await createPatientTestUser(payload, { emailPrefix, supabaseUserId })
    return { email: patient.email, supabaseUserId }
  }

  const [reportDe, reportEn, writeDe, writeEn] = await Promise.all([
    patientIdentity('report-browser-de'),
    patientIdentity('report-browser-en'),
    patientIdentity('review-browser-de'),
    patientIdentity('review-browser-en'),
  ])

  return {
    clinicId: clinic.id,
    slug: clinic.slug,
    doctorId: doctor.id,
    treatmentId: treatment.id,
    earlierDoctor: earlier.doctor.id,
    earlierTreatment: earlier.treatment.id,
    olderReview,
    originalReviewId: review.id,
    hiddenReviewId: hidden.id,
    originalReview,
    originalResponse,
    hiddenReview,
    reporters: { de: reportDe, en: reportEn },
    writers: { de: writeDe, en: writeEn },
  }
}
