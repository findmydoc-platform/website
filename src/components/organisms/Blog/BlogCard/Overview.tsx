import React, { useId } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, Calendar, Clock } from 'lucide-react'
import { AiImageDisclosureBadge } from '@/components/molecules/AiImageDisclosureBadge'
import { Heading } from '@/components/atoms/Heading'
import { FallbackImage } from '@/components/atoms/FallbackImage'
import { resolveAvatarPlaceholder } from '@/utilities/placeholders/avatar'
import { cn } from '@/utilities/ui'
import type { BlogCardBaseProps } from '@/utilities/blog/normalizePost'

/**
 * Overview variant: Compact card for related posts section (16:10 aspect ratio)
 * Used for: "Related Articles" section at bottom of blog post detail page
 * Visual: Category pill below image, compact layout, meta info with icons
 */
export const Overview: React.FC<BlogCardBaseProps & { readTimeLang?: string }> = ({
  title,
  excerpt,
  href,
  dateLabel,
  dateLang,
  readTime,
  readTimeLang,
  category,
  categoryLang,
  image,
  aiDisclosure,
  author,
  className,
}) => {
  const titleId = useId()
  const resolvedImage = image ?? {
    src: '/images/blog-placeholder-1600-900.svg',
    alt: '',
    sizes: '(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw',
    quality: 70,
  }
  const imageSizes = resolvedImage.sizes ?? '(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw'
  const imageQuality = resolvedImage.quality ?? 70
  const avatarFallback = resolveAvatarPlaceholder({
    persona: 'author',
  })
  const authorAvatar = author?.avatar || avatarFallback
  const disclosure = image && aiDisclosure

  return (
    <article className="relative isolate h-full">
      <div className={cn('group flex h-full flex-col', className)}>
        <Link
          href={href}
          aria-labelledby={titleId}
          className="absolute inset-0 z-10 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        />
        {/* Image */}
        <div className={cn('relative aspect-[16/10] overflow-hidden rounded-xl', disclosure ? 'md:mb-5' : 'mb-5')}>
          <Image
            src={resolvedImage.src}
            alt={resolvedImage.alt}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            sizes={imageSizes}
            quality={imageQuality}
          />
        </div>
        {disclosure && <AiImageDisclosureBadge display={disclosure} className="mb-2 md:mb-0" />}

        {/* Category Pill */}
        {category && (
          <div className="mb-3">
            <span
              lang={categoryLang}
              className="inline-block max-w-full rounded-full bg-primary/10 px-4 py-1.5 text-xs font-semibold wrap-anywhere text-primary"
            >
              {category}
            </span>
          </div>
        )}

        {/* Title */}
        <Heading
          id={titleId}
          as="h3"
          size="h5"
          align="left"
          className="mb-2 line-clamp-2 transition-colors group-hover:text-primary"
        >
          {title}
        </Heading>

        {/* Excerpt */}
        {excerpt && <p className="mb-4 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{excerpt}</p>}

        {/* Author Row */}
        {author && (
          <div className="mt-auto flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative h-9 w-9 flex-shrink-0 overflow-hidden rounded-full">
                <FallbackImage
                  src={authorAvatar}
                  fallbackSrc={avatarFallback}
                  alt={author.name}
                  fill
                  sizes="36px"
                  className="object-cover"
                />
              </div>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium text-foreground">{author.name}</span>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {dateLabel && (
                    <span lang={dateLang} className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {dateLabel}
                    </span>
                  )}
                  {readTime && (
                    <span className="flex items-center gap-1" lang={readTimeLang}>
                      <Clock className="h-3 w-3" />
                      {readTime}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <ArrowRight className="h-5 w-5 flex-shrink-0 text-muted-foreground transition-all group-hover:translate-x-1 group-hover:text-primary" />
          </div>
        )}
      </div>
    </article>
  )
}
