import React from 'react'
import type { ContentBlock as ContentBlockProps, PlatformContentMedia } from '@/payload-types'
import { Content } from '@/components/organisms/Content'
import type { ContentColumn, ContentImage } from '@/components/organisms/Content'
import RichText from '@/blocks/_shared/RichText'
import type { ResolveImageDisclosure } from '@/blocks/MediaBlock/Component'
import { isRecord, resolveHrefFromCMSLink, type MapCmsLinkHref } from '@/blocks/_shared/utils'
import type { ContentLocaleContext } from '@/utilities/contentLocalization'
import { versionPayloadMediaFileUrl } from '@/utilities/media/fileUrls'
import { resolveMediaAlt } from '@/utilities/media/resolveMediaImage'

function pickImageSrc(
  m?: PlatformContentMedia | number | string | null,
  preferredSize?: string,
  resolveImageDisclosure?: ResolveImageDisclosure,
): ContentImage {
  if (!m || typeof m === 'number' || typeof m === 'string') {
    return { src: undefined, width: undefined, height: undefined, alt: '' }
  }

  const sizesRecord = (m.sizes ?? {}) as Record<
    string,
    { url?: string | null; width?: number | null; height?: number | null }
  >
  const sizeKey = preferredSize && sizesRecord?.[preferredSize] ? preferredSize : undefined
  const chosen = sizeKey ? sizesRecord[sizeKey] : undefined
  const rawSrc = (chosen?.url ?? m.url) || undefined
  const src = rawSrc ? versionPayloadMediaFileUrl(rawSrc, m.updatedAt) : undefined
  const width = chosen?.width ?? m.width ?? undefined
  const height = chosen?.height ?? m.height ?? undefined
  return {
    src,
    width,
    height,
    alt: resolveMediaAlt(m) ?? '',
    aiDisclosure: src ? resolveImageDisclosure?.(m.aiDisclosure, m.aiDisclosureOnImage) : undefined,
  }
}

type LinkLike = {
  type?: 'custom' | 'reference' | null
  url?: string | null
  label?: string | null
  newTab?: boolean | null
  reference?: {
    relationTo?: string
    value?: unknown
  } | null
}

function resolvePresentLink(
  enableLink: boolean,
  link: unknown,
  contentLocale?: ContentLocaleContext,
  mapLinkHref?: MapCmsLinkHref,
): ContentColumn['link'] | undefined {
  if (!enableLink) return undefined
  if (!isRecord(link)) return undefined

  const l = link as LinkLike

  const href = resolveHrefFromCMSLink(l, contentLocale)

  if (!href) return undefined

  return {
    href: mapLinkHref?.(href) ?? href,
    label: l.label ?? null,
    newTab: !!l.newTab,
  }
}

type Props = ContentBlockProps & {
  contentLocale?: ContentLocaleContext
  mapLinkHref?: MapCmsLinkHref
  resolveImageDisclosure?: ResolveImageDisclosure
}

export const ContentBlock: React.FC<Props> = (props) => {
  const { columns, contentLocale, mapLinkHref, resolveImageDisclosure } = props

  const presentColumns: ContentColumn[] | undefined = React.useMemo(() => {
    if (!columns) return undefined

    return columns.map((col) => {
      const { enableLink, link, richText, size, image, imagePosition, imageSize, caption } = col

      const sizeKey = (size ?? 'oneThird') as ContentColumn['size']
      const preferredSize = imageSize === 'full' ? undefined : 'card'
      const imageProps = pickImageSrc(image, preferredSize, resolveImageDisclosure)

      const normalizedImagePosition = (imagePosition ?? 'top') as ContentColumn['imagePosition']
      const normalizedImageSize = (imageSize ?? 'content') as ContentColumn['imageSize']

      const richTextNode = richText ? (
        <RichText
          contentLocale={contentLocale}
          data={richText}
          enableGutter={false}
          mapLinkHref={mapLinkHref}
          resolveImageDisclosure={resolveImageDisclosure}
        />
      ) : undefined
      const presentLink = resolvePresentLink(!!enableLink, link, contentLocale, mapLinkHref)

      return {
        link: presentLink,
        richText: richTextNode,
        size: sizeKey,
        image: imageProps,
        imagePosition: normalizedImagePosition,
        imageSize: normalizedImageSize,
        caption: caption ?? null,
      }
    })
  }, [columns, contentLocale, mapLinkHref, resolveImageDisclosure])

  return <Content columns={presentColumns} />
}
