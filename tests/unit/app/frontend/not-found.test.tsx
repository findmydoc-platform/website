import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { FRONTEND_PATH_HEADER, type UiCopyLocale } from '@/i18n/requestLocale'

const notFoundCopy = {
  de: 'Fixture für eine fehlende Seite',
  en: 'Missing page fixture',
}

const headers = vi.hoisted(() => vi.fn())
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { packagedMessages } = await import('@/i18n/packagedMessages')
  return {
    getTranslations: async ({ locale, namespace }: { locale: UiCopyLocale; namespace: 'website.errors' }) => {
      const messages = packagedMessages(locale)
      return createTranslator({
        locale,
        namespace,
        messages: {
          ...messages,
          website: { ...messages.website, errors: { ...messages.website.errors, notFound: notFoundCopy[locale] } },
        },
      })
    },
  }
})
vi.mock('next/headers', () => ({ headers }))
vi.mock('@/app/(frontend)/_data/holdingLegalLinks', () => ({ getPublishedNavigationPageSlugs: async () => [] }))

it.each([
  ['/fehlende-seite', 'de'],
  ['/en/missing-page', 'en'],
] as const)('marks the 404 help on %s with the requested language', async (path, locale) => {
  headers.mockResolvedValue(new Headers({ [FRONTEND_PATH_HEADER]: path }))
  const { default: NotFound } = await import('@/app/(frontend)/not-found')
  const html = renderToStaticMarkup(await NotFound())

  expect(html).toContain(notFoundCopy[locale])
  expect(html).toMatch(new RegExp(`lang="${locale}"`))
  expect(html).toMatch(/<h1[^>]*>404<\/h1>/)
  expect(html).toMatch(/<a[^>]+href="\/"/)
})
