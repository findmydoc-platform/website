import { createHash } from 'node:crypto'
import type { ClinicMedia } from '@/payload-types'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { preserveOrCanonicalizeDescription, richTextToPlainText } from '../profile/richText'

export function effectiveGalleryText(image: ClinicMedia, locale: ContentLocale) {
  const caption = image.localizedCaption ?? (locale === 'en' ? image.caption : null)
  return {
    alt: image.localizedAlt?.trim() || (locale === 'en' ? image.alt?.trim() : '') || '',
    caption,
    captionText: richTextToPlainText(caption),
  }
}

export function galleryMediaRevision(image: ClinicMedia, locale: ContentLocale): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        image.id,
        image.updatedAt,
        image.status,
        image.filename,
        image.prefix,
        image._objectKey,
        image.storagePath,
        image.mimeType,
        image.filesize,
        image.alt,
        image.caption,
        image.localizedAlt,
        image.localizedCaption,
        locale,
      ]),
    )
    .digest('hex')
}

export function describeGalleryMedia(image: ClinicMedia, locale: ContentLocale) {
  const { alt, captionText } = effectiveGalleryText(image, locale)
  return {
    id: image.id,
    status: image.status,
    revision: galleryMediaRevision(image, locale),
    alt,
    captionText,
    ...(typeof image.width === 'number' ? { width: image.width } : {}),
    ...(typeof image.height === 'number' ? { height: image.height } : {}),
  }
}

export function localizedGalleryCaption(
  existing: ClinicMedia['localizedCaption'],
  captionText: string,
): ClinicMedia['localizedCaption'] {
  // An explicit empty caption must suppress the English legacy caption fallback.
  if (!captionText) {
    return { root: { children: [], direction: null, format: '', indent: 0, type: 'root', version: 1 } }
  }
  return preserveOrCanonicalizeDescription({ existing, nextText: captionText }) as ClinicMedia['localizedCaption']
}
