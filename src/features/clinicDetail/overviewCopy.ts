import { createTranslator, type Messages } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

export type ClinicOverviewMessages = Messages['website']['clinicProfile']

export function createClinicProfileTranslator(locale: UiCopyLocale, clinicProfile: ClinicOverviewMessages) {
  return createTranslator({ locale, messages: { clinicProfile }, namespace: 'clinicProfile' })
}

export type ClinicProfileTranslator = ReturnType<typeof createClinicProfileTranslator>
