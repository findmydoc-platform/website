import { getTranslations } from 'next-intl/server'

import { informationalCopyHref } from '@/i18n/informationalCopyPaths'
import type { PostArchiveEntry } from '@/utilities/content/serverData'
import type { ContentLocale } from '@/utilities/contentLocalization'

import { normalizeArchiveCard } from './archiveCards'

export async function localizeArchiveCards(
  entries: PostArchiveEntry[],
  locale: ContentLocale,
  blog: Awaited<ReturnType<typeof getTranslations<'blog'>>>,
  previewRoot?: string,
) {
  const alternate = locale === 'de' ? 'en' : 'de'
  const alternateBlog = entries.some((entry) => entry.locale === alternate)
    ? await getTranslations({ locale: alternate, namespace: 'blog' })
    : blog

  return entries.map((entry) => {
    const sameLanguage = entry.locale === locale
    const articleCopy = sameLanguage ? blog : alternateBlog
    const alternateLabel = locale === 'de' ? blog('archive.language.en') : blog('archive.language.de')
    return {
      ...normalizeArchiveCard(entry, articleCopy('author.editorial')),
      href: informationalCopyHref(entry.canonicalPath, previewRoot),
      lang: entry.locale,
      languageLabel: sameLanguage ? undefined : alternateLabel,
      languageLabelLang: locale,
    }
  })
}
