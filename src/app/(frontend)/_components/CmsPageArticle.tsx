import type { ReactNode } from 'react'

import { RenderBlocks, type CmsBlockCopyPreview } from '@/blocks/RenderBlocks'
import type { Page } from '@/payload-types'
import type { ContentLocale } from '@/utilities/contentLocalization'

export function CmsPageArticle({
  layout,
  locale,
  copyPreview,
  children,
}: {
  layout: Page['layout']
  locale: ContentLocale
  copyPreview?: CmsBlockCopyPreview
  children?: ReactNode
}) {
  return (
    <article className="pt-12 pb-20 sm:pt-16 sm:pb-24" lang={locale}>
      {children}
      <RenderBlocks blocks={layout} contentLocale={{ locale, fallbackLocale: false }} copyPreview={copyPreview} />
    </article>
  )
}
