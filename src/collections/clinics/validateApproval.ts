import { ValidationError, type CollectionBeforeChangeHook, type PayloadRequest } from 'payload'
import { readClinicPairs } from '@/features/clinicPairs/eligibility'
import type { Clinic } from '@/payload-types'
import { resolveMediaDescriptorFromLoadedRelation } from '@/utilities/media/relationMedia'
import { toValidationFieldErrors } from '../common/conditionalRequirements'
import { getMissingClinicApprovalRequirements } from './approvalRequirements'
import { normalizeOpeningHours, validateOpeningHours } from './openingHours'
import { relationId } from './profileGallery'

async function hasPublishedImage(req: PayloadRequest, clinicId: number, gallery: Clinic['profileGallery']) {
  const ids = (gallery ?? []).map(relationId).filter((id) => id !== null)
  if (!ids.length) return false

  const media = await req.payload.find({
    collection: 'clinicMedia',
    depth: 0,
    limit: ids.length,
    pagination: false,
    overrideAccess: true,
    req,
    select: { filename: true, url: true, updatedAt: true },
    where: {
      and: [{ id: { in: ids } }, { clinic: { equals: clinicId } }, { status: { equals: 'published' } }],
    },
  })
  return media.docs.some((image) => resolveMediaDescriptorFromLoadedRelation(image, 'clinicMedia')?.url)
}

export const validateApprovedClinicCompleteness: CollectionBeforeChangeHook<Clinic> = async ({
  data,
  originalDoc,
  req,
}) => {
  const errors = toValidationFieldErrors(getMissingClinicApprovalRequirements(data, originalDoc))

  if (data.status === 'approved' && originalDoc?.status !== 'approved') {
    const clinicId = originalDoc?.id
    const profile = { ...originalDoc, ...data }
    const hours = normalizeOpeningHours(profile.openingHours)
    if (!hours || validateOpeningHours(hours) !== true) {
      errors.push({
        path: 'openingHours',
        label: 'Opening hours',
        message: 'Enter opening hours for the whole week and mark the days the clinic is closed.',
      })
    }
    if (!clinicId || !(await hasPublishedImage(req, clinicId, profile.profileGallery))) {
      errors.push({
        path: 'profileGallery',
        label: 'Profile gallery',
        message: 'Add at least one published image of this clinic to its profile gallery.',
      })
    }
    if (!clinicId || !(await readClinicPairs({ payload: req.payload, req, clinicIds: [clinicId] })).active.length) {
      errors.push({
        path: 'status',
        label: 'Status',
        message: 'Link an active doctor to an active offer at this clinic before approving it.',
      })
    }
  }

  if (errors.length) throw new ValidationError({ collection: 'clinics', errors, id: originalDoc?.id, req })
  return data
}
