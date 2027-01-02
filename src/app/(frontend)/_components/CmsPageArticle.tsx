import type { ReactNode } from 'react'

import { RenderBlocks, type CmsBlockCopyPreview } from '@/blocks/RenderBlocks'
import type { AiImageDisclosureSettings } from '@/features/aiImageDisclosure/display'
import { loadAiImageDisclosureSettings } from '@/features/aiImageDisclosure/loadAiImageDisclosureSettings'
import type { Page, PlatformContentMedia } from '@/payload-types'
import type { ContentLocale } from '@/utilities/contentLocalization'

const hasDisclosure = (image: PlatformContentMedia | number | null | undefined) =>
  typeof image === 'object' && Boolean(image?.aiDisclosure)

function needsDisclosureSettings(block: Page['layout'][number]): boolean {
  switch (block.blockType) {
    case 'archive':
      return true
    case 'content':
      return block.columns?.some(({ image }) => hasDisclosure(image)) ?? false
    case 'mediaBlock':
      return hasDisclosure(block.media)
    case 'blogHero':
    case 'cta':
    case 'formBlock':
    default:
      return false
  }
}

export function loadCmsPageDisclosureSettings(layout: Page['layout'], locale: ContentLocale, live: boolean) {
  return layout?.some(needsDisclosureSettings) ? loadAiImageDisclosureSettings(locale, { live }) : undefined
}

export function CmsPageArticle({
  aiImageDisclosureSettings,
  layout,
  locale,
  copyPreview,
  children,
}: {
  aiImageDisclosureSettings?: AiImageDisclosureSettings
  layout: Page['layout']
  locale: ContentLocale
  copyPreview?: CmsBlockCopyPreview
  children?: ReactNode
}) {
  return (
    <article className="pt-12 pb-20 sm:pt-16 sm:pb-24" lang={locale}>
      {children}
      <RenderBlocks
        aiImageDisclosureSettings={aiImageDisclosureSettings}
        blocks={layout}
        contentLocale={{ locale, fallbackLocale: false }}
        copyPreview={copyPreview}
      />
    </article>
  )
}
