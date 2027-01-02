import type { Payload, Where } from 'payload'
import type { ClinicDetailData, ClinicReviewPage, ClinicReviewQuery } from '@/features/clinicDetail/contracts'
import { clinicReviewPageSize } from '@/features/clinicDetail/contracts'
import type { ClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { mapReviews } from './mappers'
import { findApprovedClinicReviewsByClinicId, findPublicReviewResponsesByReviewIds } from './repositories'

const withReferences: Where = { publicMeasure: { in: ['none', 'context'] } }

function publicText(clinic: ClinicDetailData, query: string, t: ClinicProfileTranslator): Where {
  const contains = query.replace(/[\\%_]/g, '\\$&')
  const term = query.toLowerCase()
  const matches = (name: string) => name.toLowerCase().includes(term)
  const doctorIds = clinic.doctors.filter(({ name }) => matches(name)).map(({ id }) => Number(id))
  const treatmentIds = clinic.treatments.filter(({ name }) => matches(name)).map(({ id }) => Number(id))
  const original: Where[] = [{ comment: { contains } }]
  if (doctorIds.length) original.push({ doctor: { in: doctorIds } })
  if (treatmentIds.length) original.push({ treatment: { in: treatmentIds } })
  const or: Where[] = [
    { publicAuthorName: { contains } },
    { and: [withReferences, { or: original }] },
    { and: [{ publicMeasure: { equals: 'context' } }, { publicNotice: { contains } }] },
    { and: [{ publicMeasure: { equals: 'redaction' } }, { publicComment: { contains } }] },
  ]
  if (matches(t('reviews.moderationPlaceholder'))) or.push({ publicMeasure: { equals: 'placeholder' } })
  if (matches(t('reviews.moderationRedaction'))) or.push({ publicMeasure: { equals: 'redaction' } })
  return { or }
}

export async function getClinicReviewPage(
  payload: Payload,
  clinic: ClinicDetailData,
  request: ClinicReviewQuery,
  t: ClinicProfileTranslator,
): Promise<ClinicReviewPage> {
  const publicDoctorIds = new Set(clinic.doctors.map((item) => Number(item.id)))
  const publicTreatmentIds = new Set(clinic.treatments.map((item) => Number(item.id)))
  const filters: Where[] = []
  if (request.rating !== 'all') filters.push({ starRating: { equals: Number(request.rating) } })
  if (request.query) filters.push(publicText(clinic, request.query, t))
  if (request.doctor !== 'all' || request.treatment !== 'all') {
    filters.push(withReferences)
    if (request.doctor !== 'all') {
      const id = Number(request.doctor)
      if (!publicDoctorIds.has(id)) return { items: [], page: 1, totalCount: 0 }
      filters.push({ doctor: { equals: id } })
    }
    if (request.treatment !== 'all') {
      const id = Number(request.treatment)
      if (!publicTreatmentIds.has(id)) return { items: [], page: 1, totalCount: 0 }
      filters.push({ treatment: { equals: id } })
    }
  }
  const fetchPage = (page: number) =>
    findApprovedClinicReviewsByClinicId(payload, clinic.clinicId, { page, filters, sort: request.sort })
  const first = await fetchPage(request.page)
  const page = Math.min(request.page, Math.max(1, Math.ceil(first.totalDocs / clinicReviewPageSize)))
  const { docs, totalDocs } = page === request.page || !first.totalDocs ? first : await fetchPage(page)
  const responses = await findPublicReviewResponsesByReviewIds(
    payload,
    docs.map((review) => review.id),
  )
  const { items } = mapReviews({
    clinicReviewCount: totalDocs,
    approvedClinicReviews: docs,
    reviewResponses: responses,
    clinicName: clinic.clinicName,
    publicDoctorIds,
    publicTreatmentIds,
  })
  return { items, page, totalCount: totalDocs }
}
