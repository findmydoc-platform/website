import { getTranslations } from 'next-intl/server'

import type { AiImageDisclosureSettings } from '@/features/aiImageDisclosure/display'
import { loadAiImageDisclosureSettings } from '@/features/aiImageDisclosure/loadAiImageDisclosureSettings'
import { informationalCopyHref } from '@/i18n/informationalCopyPaths'
import type { PostArchiveEntry } from '@/utilities/content/serverData'
import type { ContentLocale } from '@/utilities/contentLocalization'

import { normalizeArchiveCard } from './archiveCards'

export async function localizeArchiveCards(
  entries: PostArchiveEntry[],
  locale: ContentLocale,
  blog: Awaited<ReturnType<typeof getTranslations<'blog'>>>,
  {
    previewRoot,
    aiImageDisclosureSettings,
  }: {
    previewRoot?: string
    aiImageDisclosureSettings?: AiImageDisclosureSettings
  } = {},
) {
  const alternate = locale === 'de' ? 'en' : 'de'
  const usesAlternateLanguage = entries.some((entry) => entry.locale === alternate)
  const options = { live: Boolean(previewRoot) }
  const [alternateBlog, primarySettings, alternateSettings] = await Promise.all([
    usesAlternateLanguage ? getTranslations({ locale: alternate, namespace: 'blog' }) : blog,
    aiImageDisclosureSettings ?? loadAiImageDisclosureSettings(locale, options),
    usesAlternateLanguage ? loadAiImageDisclosureSettings(alternate, options) : undefined,
  ])

  return entries.map((entry) => {
    const sameLanguage = entry.locale === locale
    const articleCopy = sameLanguage ? blog : alternateBlog
    const alternateLabel = locale === 'de' ? blog('archive.language.en') : blog('archive.language.de')
    return {
      ...normalizeArchiveCard(
        entry,
        articleCopy('author.editorial'),
        sameLanguage ? primarySettings : alternateSettings,
      ),
      href: informationalCopyHref(entry.canonicalPath, previewRoot),
      lang: entry.locale,
      languageLabel: sameLanguage ? undefined : alternateLabel,
      languageLabelLang: locale,
    }
  })
}
