import type { ClinicDetailData } from '@/features/clinicDetail/contracts'
import type { ClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { clinicProfilePath } from '@/i18n/clinicProfilePath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'

import type { ClinicDetailSourceData } from './types'

function formatFacilities(
  facilities: ClinicDetailSourceData['facilities'],
  locale: UiCopyLocale,
  t: ClinicProfileTranslator,
): ClinicDetailData['facilities'] {
  if (!facilities) return undefined

  const { attributes, accessibility, inpatientBeds } = facilities
  const rows: NonNullable<ClinicDetailData['facilities']> = []
  const list = new Intl.ListFormat(locale)
  const access = []
  if (accessibility?.includes('stepFreeEntrance')) access.push(t('facilities.stepFreeEntrance'))
  if (accessibility?.includes('lift')) access.push(t('facilities.lift'))
  if (accessibility?.includes('accessibleToilet')) access.push(t('facilities.accessibleToilet'))
  if (access.length) rows.push({ label: t('facilities.accessibility'), value: list.format(access) })

  const rooms = []
  if (inpatientBeds != null) rooms.push(t('facilities.inpatientBeds', { count: inpatientBeds }))
  if (attributes?.includes('privateRooms')) rooms.push(t('facilities.privateRooms'))
  if (rooms.length) rows.push({ label: t('facilities.rooms'), value: list.format(rooms) })
  if (attributes?.includes('wifi')) rows.push({ label: t('facilities.connectivity'), value: t('facilities.wifi') })
  if (attributes?.includes('companions')) {
    rows.push({ label: t('facilities.companions'), value: t('facilities.companionsWelcome') })
  }
  return rows.length ? rows : undefined
}

export function formatClinicDetail(
  { doctors, treatments, heroImage, galleryImages, facilities, ...data }: ClinicDetailSourceData,
  locale: UiCopyLocale,
  t: ClinicProfileTranslator,
): ClinicDetailData {
  const mediaAlt = t('overview.mediaAlt', { clinic: data.clinicName })

  return {
    ...data,
    facilities: formatFacilities(facilities, locale, t),
    breadcrumbs: [
      { label: t('navigation.home'), href: locale === 'en' ? '/en' : '/' },
      { label: t('navigation.comparison'), href: LISTING_COMPARISON_PATHS[locale] },
      { label: data.clinicName, href: clinicProfilePath(data.clinicSlug, locale) },
    ],
    heroImage: { ...heroImage, alt: heroImage.alt ?? mediaAlt },
    galleryImages: galleryImages.map((image) => ({ ...image, alt: image.alt ?? mediaAlt })),
    treatments: treatments.map(({ name, comparisonHref, ...treatment }) => {
      const treatmentName = name ?? t('treatments.unnamed', { id: treatment.id })
      return {
        ...treatment,
        name: treatmentName,
        comparisonLink: comparisonHref
          ? { href: comparisonHref, label: t('treatments.compare', { treatment: treatmentName }) }
          : undefined,
      }
    }),
    doctors: doctors.map(({ name, titleKey, hasPortrait, image, ...doctor }) => {
      const doctorName = titleKey ? `${t(titleKey)} ${name}` : (name ?? t('doctors.unnamed', { id: doctor.id }))
      return {
        ...doctor,
        name: doctorName,
        image: { ...image, alt: hasPortrait && !image.alt ? t('doctors.portrait', { doctor: doctorName }) : image.alt },
      }
    }),
  }
}
