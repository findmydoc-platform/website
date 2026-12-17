import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'
import React, { useId } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Heading } from '@/components/atoms/Heading'
import { FallbackImage } from '@/components/atoms/FallbackImage'
import { resolveAvatarPlaceholder } from '@/utilities/placeholders/avatar'
import { cn } from '@/utilities/ui'
import type { BlogCardBaseProps } from '@/utilities/blog/normalizePost'

export type EnhancedVariant = 'light' | 'dark'

export type EnhancedProps = BlogCardBaseProps & {
  variant?: EnhancedVariant
  lang?: string
  languageLabel?: string
  languageLabelLang?: string
}

/**
 * Enhanced variant: Homepage card with author avatar and arrow indicator (4:3 aspect ratio)
 * Used for: Homepage blog section (on blue background) or alternative blog grids
 * Visual: Category badge, author avatar with ring, arrow animates on hover
 * Variants: 'light' for white backgrounds, 'dark' for blue/dark backgrounds
 */
export const Enhanced: React.FC<EnhancedProps> = ({
  title,
  excerpt,
  href,
  dateLabel,
  dateLang,
  lang,
  languageLabel,
  languageLabelLang,
  category,
  categoryLang,
  image,
  aiDisclosure,
  author,
  variant = 'dark',
  className,
}) => {
  const isDark = variant === 'dark'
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
  const authorName = author?.name || 'findmydoc Editorial Team'
  const disclosure = image && aiDisclosure

  return (
    <article lang={lang} className="relative isolate h-full">
      <div className={cn('group flex h-full flex-col', className)}>
        <Link
          href={href}
          hrefLang={lang}
          aria-labelledby={titleId}
          className="absolute inset-0 z-10 rounded-3xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        />
        <AiImageDisclosureFrame
          display={disclosure}
          className={cn('mb-5', category && '[--ai-disclosure-top:3.75rem]')}
        >
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl">
            <Image
              src={resolvedImage.src}
              alt={resolvedImage.alt}
              fill
              className="object-cover transition-transform duration-500 group-hover:scale-105"
              sizes={imageSizes}
              quality={imageQuality}
            />

            {/* Category badge */}
            {category && (
              <div className="absolute inset-x-4 top-4 flex justify-end">
                <span
                  lang={categoryLang}
                  className="line-clamp-2 max-w-full rounded-full bg-white px-4 py-1.5 text-xs font-semibold wrap-anywhere text-foreground shadow-md"
                >
                  {category}
                </span>
              </div>
            )}
          </div>
        </AiImageDisclosureFrame>

        <div className="mb-4 flex min-h-[7.25rem] flex-col">
          {languageLabel && (
            <p
              lang={languageLabelLang}
              className={cn('mb-2 text-xs font-medium', isDark ? 'text-white/70' : 'text-muted-foreground')}
            >
              {languageLabel}
            </p>
          )}
          {/* Title */}
          <Heading
            id={titleId}
            as="h3"
            size="h5"
            align="left"
            variant={isDark ? 'white' : 'default'}
            className={cn(
              'mb-3 line-clamp-2 min-h-[4rem] transition-colors',
              isDark ? 'group-hover:text-white/80' : 'group-hover:text-primary',
            )}
          >
            {title}
          </Heading>

          {/* Excerpt */}
          <p
            className={cn(
              'line-clamp-2 min-h-[2.9rem] text-sm leading-relaxed',
              isDark ? 'text-white/70' : 'text-muted-foreground',
              !excerpt && 'opacity-0',
            )}
            aria-hidden={!excerpt}
          >
            {excerpt || '\u00A0'}
          </p>
        </div>

        {/* Author Card with Arrow */}
        <div className="mt-auto flex items-center justify-between gap-3">
          <div
            className={cn(
              'inline-flex min-w-0 items-center gap-3 rounded-full px-2 py-1',
              isDark ? 'border border-white/15 bg-white/10 backdrop-blur-sm' : '',
            )}
          >
            <div
              className={cn(
                'relative h-10 w-10 flex-shrink-0 overflow-hidden rounded-full ring-2',
                isDark ? 'ring-white/20' : 'ring-muted',
              )}
            >
              <FallbackImage
                src={authorAvatar}
                fallbackSrc={avatarFallback}
                alt={authorName}
                fill
                sizes="40px"
                className="object-cover"
              />
            </div>
            <div className="min-w-0">
              <p className={cn('truncate text-sm font-medium', isDark ? 'text-white' : 'text-foreground')}>
                {authorName}
              </p>
              {dateLabel && (
                <p
                  lang={dateLang}
                  className={cn('truncate text-xs', isDark ? 'text-white/70' : 'text-muted-foreground')}
                >
                  {dateLabel}
                </p>
              )}
            </div>
          </div>

          <ArrowRight
            className={cn(
              'h-5 w-5 flex-shrink-0 transition-all duration-200 ease-out group-hover:translate-x-1',
              isDark ? 'text-white/70 group-hover:text-white' : 'text-muted-foreground group-hover:text-primary',
            )}
          />
        </div>
      </div>
    </article>
  )
}
