'use client'

import NextImage, { type ImageProps } from 'next/image'
import React from 'react'

import { IMAGE_PLACEHOLDER_BLUR } from '@/components/shared/media/imagePlaceholderBlur'
import { DEFAULT_IMAGE_QUALITY } from '@/imageConfig'

type FallbackSource = ImageProps['src'] | { replacementSrc: ImageProps['src']; alt: string }

type FallbackImageProps = ImageProps & {
  fallbackSrc: FallbackSource | readonly FallbackSource[]
}

export const FallbackImage: React.FC<FallbackImageProps> = ({ fallbackSrc, src, onError, ...props }) => {
  const [sourceIndex, setSourceIndex] = React.useState(0)
  const { alt, blurDataURL, fill, height, loading, placeholder, priority, quality, sizes, width, ...restProps } = props
  const sources = [src, ...[fallbackSrc].flat()]

  React.useEffect(() => {
    setSourceIndex(0)
  }, [src])

  const resolvedSizes = sizes ?? (fill ? '100vw' : undefined)

  const resolvedLoading = loading || (!priority ? 'lazy' : undefined)

  const source = sources[sourceIndex] ?? sources.at(-1) ?? src
  const isReplacement = typeof source === 'object' && 'replacementSrc' in source

  return (
    <NextImage
      {...restProps}
      alt={isReplacement ? source.alt : alt}
      blurDataURL={blurDataURL ?? IMAGE_PLACEHOLDER_BLUR}
      data-image-replacement={isReplacement || undefined}
      fill={fill}
      height={fill ? undefined : height}
      loading={resolvedLoading}
      placeholder={placeholder ?? 'blur'}
      priority={priority}
      quality={quality ?? DEFAULT_IMAGE_QUALITY}
      sizes={resolvedSizes}
      width={fill ? undefined : width}
      src={isReplacement ? source.replacementSrc : source}
      onError={(event) => {
        setSourceIndex((currentIndex) => Math.min(currentIndex + 1, sources.length - 1))
        onError?.(event)
      }}
    />
  )
}
