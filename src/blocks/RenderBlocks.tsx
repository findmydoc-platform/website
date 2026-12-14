import React, { Fragment } from 'react'

import type { Page } from '@/payload-types'
import type { ContentLocaleContext } from '@/utilities/contentLocalization'

import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { BlogHeroBlock } from '@/blocks/BlogHero/Component'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { ContentBlock } from '@/blocks/Content/Component'
import { FormBlockAdapter } from '@/blocks/Form/FormBlockAdapter'
import { MediaBlock } from '@/blocks/MediaBlock/Component'
import type { MapCmsLinkHref } from '@/blocks/_shared/utils'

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
  blocks: Page['layout'][0][]
  contentLocale?: ContentLocaleContext
  copyPreview?: CmsBlockCopyPreview
}> = (props) => {
  const { blocks, contentLocale, copyPreview } = props

  const hasBlocks = blocks && Array.isArray(blocks) && blocks.length > 0

  if (hasBlocks) {
    return (
      <Fragment>
        {blocks.map((block, index) => {
          const { blockType } = block

          if (blockType && blockType in blockComponents) {
            const Block = blockComponents[blockType] as React.ComponentType<Record<string, unknown>>

            if (Block) {
              return (
                <div className="my-16" key={index}>
                  <Block
                    {...(block as unknown as Record<string, unknown>)}
                    contentLocale={contentLocale}
                    mapLinkHref={copyPreview?.mapLinkHref}
                    {...(blockType === 'formBlock' && { copyPreview: Boolean(copyPreview) })}
                    disableInnerContainer
                  />
                </div>
              )
            }
          }
          return null
        })}
      </Fragment>
    )
  }

  return null
}
