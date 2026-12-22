import { isObject } from '@/utilities/deepMerge'
import { firstPayloadErrorMessage } from '../firstPayloadErrorMessage'
import { clinicMediaGalleryActionUrl } from './actionUrl'

export const galleryErrorFallback = 'The image could not be added to the clinic gallery.'

export async function addImageToClinicGallery(apiURL: string): Promise<void> {
  const response = await fetch(clinicMediaGalleryActionUrl(apiURL, window.location.origin), {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
  })
  if (response.ok) return

  const result: unknown = await response.json().catch(() => undefined)
  const message =
    isObject(result) && typeof result.error === 'string' && result.error.trim()
      ? result.error
      : (firstPayloadErrorMessage(result) ?? galleryErrorFallback)
  throw new Error(message)
}
