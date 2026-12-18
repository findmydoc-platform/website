import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import type { StaticImageData } from 'next/image'
import type { ElementType, Ref } from 'react'

export interface Props {
  aiDisclosure?: AiImageDisclosureDisplay
  alt?: string
  className?: string
  fill?: boolean
  htmlElement?: ElementType | null
  imgClassName?: string
  onClick?: () => void
  onError?: () => void
  onLoad?: () => void
  loading?: 'lazy' | 'eager'
  preload?: boolean
  priority?: boolean
  quality?: number
  ref?: Ref<HTMLImageElement | HTMLVideoElement | null>
  src?: StaticImageData | string
  width?: number
  height?: number
  size?: string
  videoClassName?: string
  type?: 'video' | 'image'
}
