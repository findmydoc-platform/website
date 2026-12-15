import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import type { PlatformContentMedia } from '@/payload-types'
import type { ContentLocale } from '@/utilities/contentLocalization'

const disclosureCopy = {
  de: {
    generated: {
      label: 'KI-generiert',
      explanation: 'Dieses Bild wurde mit künstlicher Intelligenz erstellt.',
      informationLabel: 'Über die Bildkennzeichnung „KI-generiert“',
    },
    modified: {
      label: 'Mit KI verändert',
      explanation: 'Dieses Bild wurde mit künstlicher Intelligenz verändert.',
      informationLabel: 'Über die Bildkennzeichnung „Mit KI verändert“',
    },
  },
  en: {
    generated: {
      label: 'AI-generated',
      explanation: 'This image was created using artificial intelligence.',
      informationLabel: 'About the “AI-generated” image label',
    },
    modified: {
      label: 'Modified with AI',
      explanation: 'This image was modified using artificial intelligence.',
      informationLabel: 'About the “Modified with AI” image label',
    },
  },
} satisfies Record<
  ContentLocale,
  Record<NonNullable<PlatformContentMedia['aiDisclosure']>, Omit<AiImageDisclosureDisplay, 'lang'>>
>

export function getAiImageDisclosureDisplay(
  disclosure: PlatformContentMedia['aiDisclosure'],
  locale: ContentLocale,
): AiImageDisclosureDisplay | undefined {
  if (!disclosure) return undefined

  return { ...disclosureCopy[locale][disclosure], lang: locale }
}
