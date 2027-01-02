import { Overlay } from './Overlay'
import { Simple } from './Simple'
import { Enhanced } from './Enhanced'
import { Overview } from './Overview'

export const BlogCard = {
  Overlay,
  Simple,
  Enhanced,
  Overview,
}

export type { BlogCardBaseProps, BlogCardImageProps, BlogCardAuthorProps } from '@/utilities/blog/normalizePost'
export type { EnhancedVariant, EnhancedProps } from './Enhanced'
export type { OverlayProps } from './Overlay'
