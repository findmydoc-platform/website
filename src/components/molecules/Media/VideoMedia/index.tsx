'use client'

import { cn } from '@/utilities/ui'
import type React from 'react'

import type { Props as MediaProps } from '../types'

export const VideoMedia: React.FC<MediaProps> = (props) => {
  const { onClick, src, videoClassName } = props

  if (!src || typeof src !== 'string') return null

  return (
    <video autoPlay className={cn(videoClassName)} controls={false} loop muted onClick={onClick} playsInline>
      <source src={src} />
    </video>
  )
}
