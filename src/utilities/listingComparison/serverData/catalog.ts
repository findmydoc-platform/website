import type { Payload } from 'payload'
import type { Clinic } from '@/payload-types'
import { buildFreshnessSignals } from '@/utilities/freshness'
import { findLatestIsoTimestampString } from '@/utilities/timestamps'
import { extractRelationId } from './relations'
import {
  findAllApprovedClinics,
  findAllCities,
  findAllSpecialties,
  findAllTreatments,
  findClinicTreatmentsForClinics,
  findLatestApprovedReviewDateForClinics,
} from './repositories'

function isVerifiedClinic({ verification }: Pick<Clinic, 'verification'>): boolean {
  return verification === 'bronze' || verification === 'silver' || verification === 'gold'
}

function collectPrices(offers: Awaited<ReturnType<typeof findClinicTreatmentsForClinics>>['offers']) {
  const prices = new Map<number, Map<number, number>>()
  for (const offer of offers) {
    const clinicId = extractRelationId(offer.clinic)
    const treatmentId = extractRelationId(offer.treatment)
    const price = offer.price
    if (!clinicId || !treatmentId || typeof price !== 'number' || !Number.isFinite(price)) continue

    const byTreatment = prices.get(clinicId) ?? new Map<number, number>()
    byTreatment.set(treatmentId, Math.min(byTreatment.get(treatmentId) ?? price, price))
    prices.set(clinicId, byTreatment)
  }
  return prices
}

export async function readListingComparisonCatalog(payload: Payload) {
  const [cities, treatments, specialties, clinics] = await Promise.all([
    findAllCities(payload),
    findAllTreatments(payload),
    findAllSpecialties(payload),
    findAllApprovedClinics(payload),
  ])

  const approvedClinicIds = clinics.map((clinic) => clinic.id)
  const [{ offers, pairUpdates }, latestPatientReviewAt] = await Promise.all([
    findClinicTreatmentsForClinics(payload, approvedClinicIds),
    findLatestApprovedReviewDateForClinics(payload, approvedClinicIds),
  ])

  const prices = collectPrices(offers)
  const approvedClinics = clinics.map(({ id, name, address, averageRating, verification }) => ({
    id,
    name,
    averageRating,
    verification,
    cityId: extractRelationId(address?.city),
    prices: Array.from(prices.get(id) ?? []),
  }))

  return {
    cityDocs: cities.map(({ id, name, displayName }) => ({ id, name, displayName })),
    treatmentDocs: treatments.map(({ id, name, displayName, medicalSpecialty }) => ({
      id,
      name,
      displayName,
      medicalSpecialty: extractRelationId(medicalSpecialty),
    })),
    specialtyDocs: specialties.map(({ id, name, displayName, parentSpecialty }) => ({
      id,
      name,
      displayName,
      parentSpecialty: extractRelationId(parentSpecialty),
    })),
    approvedClinics,
    metrics: {
      verifiedClinics: clinics.filter(isVerifiedClinic).length,
      treatmentTypes: treatments.length,
      cities: new Set(approvedClinics.map((clinic) => clinic.cityId).filter(Boolean)).size,
      priceEntries: approvedClinics.reduce((total, clinic) => total + clinic.prices.length, 0),
    },
    freshness: buildFreshnessSignals({
      updatedAt: findLatestIsoTimestampString([
        ...clinics.map((clinic) => clinic.updatedAt),
        ...pairUpdates,
        ...offers.map((offer) => offer.updatedAt),
        ...cities.map((city) => city.updatedAt),
        ...treatments.map((treatment) => treatment.updatedAt),
        ...specialties.map((specialty) => specialty.updatedAt),
      ]),
      latestPatientReviewAt,
      sourceCollections: [
        'clinics',
        'clinictreatments',
        'doctors',
        'doctortreatments',
        'reviews',
        'cities',
        'treatments',
        'medical-specialties',
      ],
    }),
  }
}

export type ListingComparisonCatalog = Awaited<ReturnType<typeof readListingComparisonCatalog>>
