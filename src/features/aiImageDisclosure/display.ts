import type {
  AiImageDisclosureDisplay,
  AiImageDisclosurePlacement,
} from '@findmydoc-platform/payload-ai-image-disclosure/react'
import type { PlatformContentMedia } from '@/payload-types'
import type { ContentLocale } from '@/utilities/contentLocalization'

type Disclosure = NonNullable<PlatformContentMedia['aiDisclosure']>

export type AiImageDisclosureSettings = Partial<
  Record<Disclosure, { explanation?: string | null; additionalInformation?: string | null } | null>
> & {
  desktopPlacement?: AiImageDisclosurePlacement | null
  mobilePlacement?: AiImageDisclosurePlacement | null
  badgeBackgroundOpacity?: number | null
}

const disclosureCopy = {
  de: {
    generated: {
      label: 'Mit KI erstellt',
      explanation: 'Dieses Bild wurde mit künstlicher Intelligenz erstellt.',
      informationLabel: 'Über die Bildkennzeichnung „Mit KI erstellt“',
    },
    modified: {
      label: 'Mit KI bearbeitet',
      explanation: 'Dieses Bild wurde mit künstlicher Intelligenz verändert.',
      informationLabel: 'Über die Bildkennzeichnung „Mit KI bearbeitet“',
    },
  },
  en: {
    generated: {
      label: 'AI-generated',
      explanation: 'This image was created using artificial intelligence.',
      informationLabel: 'About the “AI-generated” image label',
    },
    modified: {
      label: 'AI-edited',
      explanation: 'This image was modified using artificial intelligence.',
      informationLabel: 'About the “AI-edited” image label',
    },
  },
} satisfies Record<ContentLocale, Record<Disclosure, Omit<AiImageDisclosureDisplay, 'lang'>>>

export function getAiImageDisclosureDisplay(
  disclosure: PlatformContentMedia['aiDisclosure'],
  locale: ContentLocale,
  settings?: AiImageDisclosureSettings,
  requiresOverlay?: boolean | null,
): AiImageDisclosureDisplay | undefined {
  if (!disclosure) return undefined

  const defaults = disclosureCopy[locale][disclosure]
  const custom = settings?.[disclosure]

  return {
    ...defaults,
    explanation: custom?.explanation?.trim() || defaults.explanation,
    additionalInformation: custom?.additionalInformation?.trim() || undefined,
    desktopPlacement: settings?.desktopPlacement ?? undefined,
    mobilePlacement: settings?.mobilePlacement ?? undefined,
    badgeBackgroundOpacity: settings?.badgeBackgroundOpacity ?? undefined,
    requiresOverlay: requiresOverlay === true,
    lang: locale,
  }
}
