import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'
import React, { Fragment } from 'react'

import type { Props } from './types'

import { ImageMedia } from './ImageMedia'
import { VideoMedia } from './VideoMedia'

export const Media: React.FC<Props> = (props) => {
  const { className, htmlElement = 'div', type } = props

  const isVideo = type === 'video'
  const Tag = htmlElement || Fragment
  const aiDisclosure = !isVideo && props.src ? props.aiDisclosure : undefined
  const media = isVideo ? <VideoMedia {...props} /> : <ImageMedia {...props} />

  return (
    <Tag {...(htmlElement !== null ? { className } : {})}>
      {aiDisclosure ? (
        <AiImageDisclosureFrame
          display={aiDisclosure}
          className={props.fill ? 'h-full' : 'w-fit max-w-full [&>img]:mb-0'}
        >
          {props.fill ? <div className="relative h-full">{media}</div> : media}
        </AiImageDisclosureFrame>
      ) : (
        media
      )}
    </Tag>
  )
}
