import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'
import { formatDateTime } from '@/utilities/formatDateTime'
import React from 'react'
import { Calendar, Clock } from 'lucide-react'

import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { Container } from '@/components/molecules/Container'
import { Breadcrumb, type BreadcrumbItem } from '@/components/molecules/Breadcrumb'
import { Heading } from '@/components/atoms/Heading'
import { FallbackImage } from '@/components/atoms/FallbackImage'
import { resolveAvatarPlaceholder } from '@/utilities/placeholders/avatar'
import type { StaticImageData } from 'next/image'

const BLOG_PLACEHOLDER_SRC = '/images/blog-placeholder-1600-900.svg'

export type PostHeroProps = {
  title: string
  excerpt?: string
  categories?: string[]
  categoryLang?: string
  author?: {
    name: string
    role?: string
    avatar?: string
  }
  /** @deprecated Use author.name instead */
  authors?: string
  publishedAt?: string
  dateLabel?: string
  breadcrumbLabel?: string
  readTime?: string
  readTimeLang?: string
  breadcrumbs?: BreadcrumbItem[]
  image?: {
    src: string | StaticImageData
    fallbackSrc?: string | StaticImageData
    alt: string
    width?: number
    height?: number
    sizes?: string
    quality?: number
  }
  aiDisclosure?: AiImageDisclosureDisplay
  overlayOpacity?: number
}

export const PostHero: React.FC<PostHeroProps> = ({
  title,
  excerpt,
  categories,
  categoryLang,
  author,
  authors, // deprecated
  publishedAt,
  dateLabel,
  breadcrumbLabel,
  readTime,
  readTimeLang,
  breadcrumbs,
  image,
  aiDisclosure,
  overlayOpacity = 72,
}) => {
  // Backward compatibility: use authors if author not provided.
  // Keep a consistent row in the hero even when CMS author data is incomplete.
  const displayAuthor = author || (authors ? { name: authors } : { name: 'findmydoc Editorial Team' })
  const primaryCategory = categories?.[0]
  const avatarFallback = resolveAvatarPlaceholder({
    persona: 'author',
  })
  const authorAvatar = displayAuthor?.avatar || avatarFallback
  const authorRole = displayAuthor?.role || (author ? 'Author' : 'Editorial Team')
  const resolvedImage = image ?? { src: BLOG_PLACEHOLDER_SRC, alt: '' }
  const disclosure = image ? aiDisclosure : undefined
  const replacement = { replacementSrc: BLOG_PLACEHOLDER_SRC, alt: '' }
  const clampedOverlayOpacity = Math.max(0, Math.min(100, overlayOpacity))
  const strongOverlay = clampedOverlayOpacity / 100
  const softOverlay = Math.max(strongOverlay * 0.55, 0)
  const midOverlay = Math.max(strongOverlay * 0.3, 0)
  const topOverlay = Math.max(strongOverlay * 0.1, 0)

  return (
    <AiImageDisclosureFrame
      display={disclosure}
      layout="hero"
      className="relative isolate overflow-hidden has-[[data-image-replacement]]:[&_[data-ai-image-disclosure-badge]]:hidden [body:has([data-floating-cookie-settings])_&]:[--ai-disclosure-right:5rem]"
    >
      <div className="absolute inset-0 -z-10 select-none">
        <FallbackImage
          fill
          priority
          className="object-cover"
          src={resolvedImage.src}
          fallbackSrc={resolvedImage.fallbackSrc ? [resolvedImage.fallbackSrc, replacement] : replacement}
          alt={resolvedImage.alt}
          width={resolvedImage.width}
          height={resolvedImage.height}
          sizes={resolvedImage.sizes}
          quality={resolvedImage.quality}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{ backgroundColor: `rgba(0, 0, 0, ${softOverlay})` }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(to top, rgba(0, 0, 0, ${strongOverlay}), rgba(0, 0, 0, ${midOverlay}), rgba(0, 0, 0, ${topOverlay}))`,
          }}
        />
      </div>

      <Container className="relative z-10 flex min-h-[26rem] items-end py-16 text-white sm:min-h-[30rem] sm:py-20 md:min-h-[38rem] md:py-28 lg:min-h-[42rem] lg:py-32">
        <div className="grid w-full grid-cols-1 lg:grid-cols-12">
          <div className="text-left lg:col-span-7 lg:col-start-3">
            {/* Breadcrumb Navigation */}
            {breadcrumbs && breadcrumbs.length > 0 && (
              <Breadcrumb items={breadcrumbs} label={breadcrumbLabel} variant="light" className="mb-4 sm:mb-6" />
            )}

            {/* Category Badge */}
            {primaryCategory && (
              <span
                lang={categoryLang}
                className="mb-4 inline-block max-w-full rounded-full bg-primary px-3 py-1 text-xs wrap-anywhere text-white sm:mb-6 sm:px-4 sm:py-1.5 sm:text-sm"
              >
                {primaryCategory}
              </span>
            )}

            {/* Title */}
            <Heading
              as="h1"
              size="h1"
              align="left"
              variant="white"
              className="mb-4 max-w-4xl text-3xl sm:text-4xl md:mb-5 md:text-5xl lg:text-6xl"
            >
              {title}
            </Heading>

            {/* Excerpt */}
            {excerpt && (
              <p className="mb-8 max-w-3xl text-base text-white/90 sm:text-lg md:mb-10 md:max-w-4xl md:text-xl">
                {excerpt}
              </p>
            )}

            {/* Author & Meta Info */}
            <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center md:gap-6">
              {/* Author with Avatar */}
              {displayAuthor && (
                <div className="flex items-center gap-3">
                  <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-full ring-2 ring-white/20">
                    <FallbackImage
                      src={authorAvatar}
                      fallbackSrc={avatarFallback}
                      alt={displayAuthor.name}
                      fill
                      loading="eager"
                      sizes="48px"
                      className="object-cover"
                    />
                  </div>
                  <div className="flex flex-col">
                    <p className="font-semibold text-white" lang={author || authors ? undefined : 'en'}>
                      {displayAuthor.name}
                    </p>
                    {authorRole && (
                      <p className="text-sm text-white/70" lang={displayAuthor.role ? undefined : 'en'}>
                        {authorRole}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Date & Read Time */}
              <div className="flex flex-wrap items-center gap-3 text-sm text-white/80 sm:gap-5">
                {publishedAt && (
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-4 w-4" />
                    <time dateTime={publishedAt}>{dateLabel ?? formatDateTime(publishedAt)}</time>
                  </div>
                )}
                {readTime && (
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-4 w-4" />
                    <span lang={readTimeLang}>{readTime}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </Container>
    </AiImageDisclosureFrame>
  )
}
