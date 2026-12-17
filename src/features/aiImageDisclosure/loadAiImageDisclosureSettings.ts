import 'server-only'

import type { ContentLocale } from '@/utilities/contentLocalization'
import { getCachedGlobal, getGlobal } from '@/utilities/getGlobals'

import type { AiImageDisclosureSettings } from './display'

export async function loadAiImageDisclosureSettings(
  locale: ContentLocale,
  { live = false }: { live?: boolean } = {},
): Promise<AiImageDisclosureSettings> {
  const slug = 'aiImageDisclosureSettings'
  const { generated, modified, desktopPlacement, mobilePlacement, badgeBackgroundOpacity } = live
    ? await getGlobal(slug, 0, locale)
    : await getCachedGlobal(slug, 0, locale)()
  return { generated, modified, desktopPlacement, mobilePlacement, badgeBackgroundOpacity }
}
