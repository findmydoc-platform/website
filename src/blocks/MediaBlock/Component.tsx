import type { StaticImageData } from 'next/image'
import React from 'react'
import type { MediaBlock as MediaBlockPayload, PlatformContentMedia } from '@/payload-types'
import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { MediaBlock as MediaBlockOrganism } from '@/components/organisms/MediaBlock'
import RichText from '@/blocks/_shared/RichText'
import type { MapCmsLinkHref } from '@/blocks/_shared/utils'
import type { ContentLocaleContext } from '@/utilities/contentLocalization'
import { versionPayloadMediaFileUrl } from '@/utilities/media/fileUrls'
import { resolveMediaAlt, resolveMediaImage } from '@/utilities/media/resolveMediaImage'

export type ResolveImageDisclosure = (
  choice: PlatformContentMedia['aiDisclosure'],
  requiresOverlay?: boolean | null,
) => AiImageDisclosureDisplay | undefined

type Props = MediaBlockPayload & {
  breakout?: boolean
  captionClassName?: string
  className?: string
  contentLocale?: ContentLocaleContext
  enableGutter?: boolean
  imgClassName?: string
  mapLinkHref?: MapCmsLinkHref
  resolveImageDisclosure?: ResolveImageDisclosure
  staticImage?: StaticImageData
  disableInnerContainer?: boolean
}

const MediaBlockComponent: React.FC<Props> = (props) => {
  const {
    captionClassName,
    className,
    contentLocale,
    enableGutter,
    imgClassName,
    mapLinkHref,
    media,
    resolveImageDisclosure,
    staticImage,
    disableInnerContainer,
  } = props

  let src: string | undefined
  let width: number | undefined
  let height: number | undefined
  let alt: string | undefined
  let size: string | undefined
  let quality: number | undefined
  let type: 'video' | 'image' | undefined
  let captionNode: React.ReactNode
  let aiDisclosure: AiImageDisclosureDisplay | undefined

  if (media && typeof media === 'object') {
    const m = media as PlatformContentMedia
    if (m.mimeType?.includes('video')) {
      src = m.url ? versionPayloadMediaFileUrl(m.url, m.updatedAt) : undefined
      width = m.width || undefined
      height = m.height || undefined
      alt = resolveMediaAlt(m)
      type = 'video'
    } else {
      const image = resolveMediaImage(m, {
        usage: 'content',
      })
      src = image?.src
      width = image?.width
      height = image?.height
      alt = image?.alt
      size = image?.sizes
      quality = image?.quality
      if (image && !staticImage) aiDisclosure = resolveImageDisclosure?.(m.aiDisclosure, m.aiDisclosureOnImage)
    }
    const caption = m.localizedCaption ?? m.caption
    if (caption) {
      captionNode = (
        <RichText
          className="text-sm text-muted-foreground"
          contentLocale={contentLocale}
          data={caption}
          enableGutter={false}
          enableProse={false}
          mapLinkHref={mapLinkHref}
        />
      )
    }
  }

  return (
    <MediaBlockOrganism
      captionClassName={captionClassName}
      className={className}
      enableGutter={enableGutter}
      imgClassName={imgClassName}
      staticImage={staticImage}
      disableInnerContainer={disableInnerContainer}
      src={src}
      width={width}
      height={height}
      alt={alt}
      size={size}
      quality={quality}
      type={type}
      caption={captionNode}
      aiDisclosure={aiDisclosure}
    />
  )
}

export { MediaBlockComponent as MediaBlock }
