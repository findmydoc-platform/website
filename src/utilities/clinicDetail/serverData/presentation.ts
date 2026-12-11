import type { ClinicDetailData } from '@/features/clinicDetail/contracts'
import type { ClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { clinicProfilePath } from '@/i18n/clinicProfilePath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'

import type { ClinicDetailSourceData } from './types'

export function formatClinicDetail(
  { doctors, treatments, heroImage, galleryImages, ...data }: ClinicDetailSourceData,
  locale: UiCopyLocale,
  t: ClinicProfileTranslator,
): ClinicDetailData {
  const mediaAlt = t('overview.mediaAlt', { clinic: data.clinicName })

  return {
    ...data,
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
