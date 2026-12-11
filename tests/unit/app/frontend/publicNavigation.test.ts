import { describe, expect, it, vi } from 'vitest'

import { localizePublicNavigation } from '@/app/(frontend)/_data/publicNavigation'
import { getPublicChromeCopy } from '@/features/uiCopy/publicChrome'

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { packagedMessages } = await import('@/i18n/packagedMessages')
  return {
    getTranslations: async ({ locale, namespace }: { locale: 'de' | 'en'; namespace: 'website.chrome' }) =>
      createTranslator({ locale, namespace, messages: packagedMessages(locale) }),
  }
})

describe('public navigation editorial links', () => {
  const headerItems = [
    { href: '/en/about?ref=navigation#team', label: 'Synthetic about link', newTab: false },
    { href: '/en/partners/clinics#application', label: 'Synthetic application link', newTab: false },
  ]

  it('preserves query and fragment while selecting independently published locales', async () => {
    const result = localizePublicNavigation({
      headerItems,
      footerGroups: [],
      locale: 'en',
      holding: false,
      copy: await getPublicChromeCopy('en'),
      legalLinks: {},
      editorial: { about: { de: true, en: false }, clinicPartners: { de: false, en: true } },
    })

    expect(result.headerItems).toMatchObject([
      { href: '/about?ref=navigation#team', hrefLang: 'de' },
      { href: '/en/partners/clinics#application', hrefLang: 'en' },
    ])
  })

  it('omits a destination when neither language has been published', async () => {
    const result = localizePublicNavigation({
      headerItems,
      footerGroups: [],
      locale: 'de',
      holding: false,
      copy: await getPublicChromeCopy('de'),
      legalLinks: {},
      editorial: { about: { de: false, en: false }, clinicPartners: { de: false, en: true } },
    })

    expect(result.headerItems).toMatchObject([{ href: '/en/partners/clinics#application', hrefLang: 'en' }])
  })
})
