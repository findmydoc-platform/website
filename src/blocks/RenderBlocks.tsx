import React, { Fragment } from 'react'

import type { Page } from '@/payload-types'
import { DEFAULT_CONTENT_LOCALE, type ContentLocaleContext } from '@/utilities/contentLocalization'

import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { BlogHeroBlock } from '@/blocks/BlogHero/Component'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { ContentBlock } from '@/blocks/Content/Component'
import { FormBlockAdapter } from '@/blocks/Form/FormBlockAdapter'
import { MediaBlock, type ResolveImageDisclosure } from '@/blocks/MediaBlock/Component'
import type { MapCmsLinkHref } from '@/blocks/_shared/utils'
import { getAiImageDisclosureDisplay, type AiImageDisclosureSettings } from '@/features/aiImageDisclosure/display'

const blockComponents = {
  archive: ArchiveBlock,
  blogHero: BlogHeroBlock,
  content: ContentBlock,
  cta: CallToActionBlock,
  formBlock: FormBlockAdapter,
  mediaBlock: MediaBlock,
}

export type CmsBlockCopyPreview = { mapLinkHref: MapCmsLinkHref }

export const RenderBlocks: React.FC<{
  aiImageDisclosureSettings?: AiImageDisclosureSettings
  blocks: Page['layout'][0][]
  contentLocale?: ContentLocaleContext
  copyPreview?: CmsBlockCopyPreview
}> = ({ aiImageDisclosureSettings, blocks, contentLocale, copyPreview }) => {
  if (!Array.isArray(blocks) || !blocks.length) return null

  const locale = contentLocale?.locale ?? DEFAULT_CONTENT_LOCALE
  const resolveImageDisclosure: ResolveImageDisclosure = (choice, requiresOverlay) =>
    getAiImageDisclosureDisplay(choice, locale, aiImageDisclosureSettings, requiresOverlay)

  return (
    <Fragment>
      {blocks.map((block, index) => {
        const { blockType } = block
        if (!Object.hasOwn(blockComponents, blockType)) return null
        const Block = blockComponents[blockType] as React.ComponentType<Record<string, unknown>>

        return (
          <div className="my-16" key={index}>
            <Block
              {...(block as unknown as Record<string, unknown>)}
              contentLocale={contentLocale}
              mapLinkHref={copyPreview?.mapLinkHref}
              {...(blockType === 'formBlock' && { copyPreview: Boolean(copyPreview) })}
              {...(blockType === 'archive' && { aiImageDisclosureSettings })}
              resolveImageDisclosure={resolveImageDisclosure}
              disableInnerContainer
            />
          </div>
        )
      })}
    </Fragment>
  )
}
