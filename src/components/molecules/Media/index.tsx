import React, { Fragment } from 'react'

import { AiImageDisclosureBadge } from '@/components/molecules/AiImageDisclosureBadge'
import { cn } from '@/utilities/ui'

import type { Props } from './types'

import { ImageMedia } from './ImageMedia'
import { VideoMedia } from './VideoMedia'

export const Media: React.FC<Props> = (props) => {
  const { className, htmlElement = 'div', type } = props

  const isVideo = type === 'video'
  const Tag = htmlElement || Fragment
  const aiDisclosure = isVideo ? undefined : props.aiDisclosure

  return (
    <Tag
      {...(htmlElement !== null
        ? {
            className: aiDisclosure ? cn('relative max-md:[&>img]:mb-0', className) : className,
          }
        : {})}
    >
      {isVideo ? <VideoMedia {...props} /> : <ImageMedia {...props} />}
      {aiDisclosure && <AiImageDisclosureBadge display={aiDisclosure} />}
    </Tag>
  )
}
