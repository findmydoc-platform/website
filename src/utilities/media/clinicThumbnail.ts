import type { Payload } from 'payload'

import type { Clinic } from '@/payload-types'
import type { UiCopyLocale } from '@/i18n/requestLocale'

import { buildMediaDescriptorsByOwnerId, type MediaDescriptor } from './relationMedia'

export const CLINIC_THUMBNAIL_PLACEHOLDER = '/images/placeholders/clinic-placeholder.webp'

export async function buildClinicThumbnailDescriptorsByClinicId({
  payload,
  clinics,
  locale,
}: {
  payload: Payload
  clinics: Clinic[]
  locale: UiCopyLocale
}): Promise<Map<number, MediaDescriptor>> {
  return buildMediaDescriptorsByOwnerId({
    payload,
    items: clinics,
    collection: 'clinicMedia',
    locale,
    fallbackToDefaultAlt: true,
    getOwnerId: (clinic) => clinic.id,
    getRelation: (clinic) => clinic.thumbnail,
  })
}
