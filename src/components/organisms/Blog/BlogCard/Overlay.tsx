import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'
import React, { useId } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Heading } from '@/components/atoms/Heading'
import { FallbackImage } from '@/components/atoms/FallbackImage'
import { resolveAvatarPlaceholder } from '@/utilities/placeholders/avatar'
import { cn } from '@/utilities/ui'
import type { BlogCardBaseProps } from '@/utilities/blog/normalizePost'

export type OverlayProps = BlogCardBaseProps & {
  lang?: string
  languageLabel?: string
  languageLabelLang?: string
  overlayOpacity?: number
}

/**
 * Overlay variant: Featured card with full-bleed image and gradient overlay (21:9 aspect ratio)
 * Used for: Featured/latest article at top of blog listing page
 * Visual: Category badge top-left, large title over image with gradient, author info at bottom
 */
export const Overlay: React.FC<OverlayProps> = ({
  title,
  excerpt,
  href,
  dateLabel,
  dateLang,
  category,
  categoryLang,
  image,
  aiDisclosure,
  author,
  overlayOpacity = 80,
  className,
  lang,
  languageLabel,
  languageLabelLang,
}) => {
  const languageLabelId = useId()
  const resolvedImage = image ?? {
    src: '/images/blog-placeholder-1600-900.svg',
    alt: 'Blog placeholder',
    sizes: '(max-width: 768px) 100vw, (max-width: 1200px) 90vw, 1200px',
    quality: 70,
  }
  const imageSizes = resolvedImage.sizes ?? '(max-width: 768px) 100vw, (max-width: 1200px) 90vw, 1200px'
  const imageQuality = resolvedImage.quality ?? 70
  const avatarFallback = resolveAvatarPlaceholder({
    persona: 'author',
  })
  const authorAvatar = author?.avatar || avatarFallback
  const authorName = author?.name || 'findmydoc Editorial Team'
  const clampedOpacity = Math.max(0, Math.min(100, overlayOpacity))
  const fromOpacity = clampedOpacity / 100
  const viaOpacity = Math.max(fromOpacity - 0.4, 0)
  const disclosure = image && aiDisclosure
  const copyOverlaysImage = disclosure?.desktopPlacement !== 'below' || disclosure.requiresOverlay

  return (
    <article lang={lang} className="relative isolate h-full">
      <div className={cn('group block h-full rounded-3xl md:rounded-4xl', className)}>
        <Link
          href={href}
          aria-label={title}
          aria-describedby={languageLabel ? languageLabelId : undefined}
          hrefLang={lang}
          lang={lang}
          className="absolute inset-0 z-10 rounded-3xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none md:rounded-4xl"
        />
        <div
          className={cn(
            'relative overflow-hidden rounded-3xl border border-border/50 bg-card shadow-sm ring-1 ring-black/5 md:rounded-4xl',
            copyOverlaysImage && 'md:aspect-[21/9] md:border-0 md:bg-transparent md:shadow-none md:ring-0',
            copyOverlaysImage && disclosure && 'md:min-h-96',
          )}
        >
          <AiImageDisclosureFrame
            display={disclosure}
            className={cn(
              copyOverlaysImage && 'md:inset-0 md:[--ai-disclosure-frame-position:absolute]',
              category && '[--ai-disclosure-top:3.75rem]',
            )}
          >
            <div
              className={cn(
                'relative aspect-[16/10] overflow-hidden',
                copyOverlaysImage ? 'md:aspect-auto md:h-full' : 'md:aspect-[21/9]',
              )}
            >
              <Image
                src={resolvedImage.src}
                alt=""
                fill
                className="object-cover transition-transform duration-700 group-hover:scale-105"
                sizes={imageSizes}
                quality={imageQuality}
                priority
              />

              {copyOverlaysImage && (
                <div
                  className="absolute inset-0 hidden md:block"
                  style={{
                    backgroundImage: `linear-gradient(to top, rgba(0,0,0,${fromOpacity}), rgba(0,0,0,${viaOpacity}), rgba(0,0,0,0))`,
                  }}
                />
              )}

              {category && (
                <div className="absolute inset-x-3 top-3 md:top-6 md:right-auto md:left-6">
                  <span
                    title={category}
                    lang={categoryLang}
                    className="line-clamp-2 w-fit max-w-full rounded-full bg-white px-3 py-1 text-[11px] leading-tight font-semibold break-words text-foreground shadow-md sm:px-4 sm:py-1.5 sm:text-xs"
                  >
                    {category}
                  </span>
                </div>
              )}
            </div>
          </AiImageDisclosureFrame>

          <div
            className={cn(
              'p-4 md:p-8',
              copyOverlaysImage && 'md:pointer-events-none md:absolute md:inset-x-0 md:bottom-0',
              copyOverlaysImage && disclosure && 'md:pb-16',
            )}
          >
            {languageLabel && (
              <span
                id={languageLabelId}
                lang={languageLabelLang}
                className={cn(
                  'mb-1 block text-xs font-medium text-foreground/75',
                  copyOverlaysImage && 'md:text-white/90',
                )}
              >
                {languageLabel}
              </span>
            )}
            <Heading
              as="h3"
              size="h3"
              align="left"
              className={cn(
                'mb-2 line-clamp-3 text-xl leading-tight transition-colors group-hover:text-primary md:mb-3 md:line-clamp-2 md:max-w-[80%] md:text-3xl lg:text-4xl',
                copyOverlaysImage && 'md:text-white md:group-hover:text-white/90',
              )}
            >
              {title}
            </Heading>

            {excerpt && (
              <p
                className={cn(
                  'mb-4 line-clamp-3 text-sm leading-relaxed text-foreground/75 md:line-clamp-2 md:max-w-[80%] md:text-base',
                  copyOverlaysImage && 'md:text-white/80',
                )}
              >
                {excerpt}
              </p>
            )}

            <div className="flex min-w-0 items-center gap-3 md:gap-4">
              <div
                className={cn(
                  'relative h-9 w-9 flex-shrink-0 overflow-hidden rounded-full ring-2 ring-border/40 md:h-10 md:w-10',
                  copyOverlaysImage && 'md:ring-white/30',
                )}
              >
                <FallbackImage
                  src={authorAvatar}
                  fallbackSrc={avatarFallback}
                  alt=""
                  fill
                  sizes="40px"
                  className="object-cover"
                />
              </div>
              <div className="flex min-w-0 flex-col">
                <span
                  className={cn('truncate text-sm font-medium text-foreground', copyOverlaysImage && 'md:text-white')}
                >
                  {authorName}
                </span>
                {dateLabel && (
                  <span
                    lang={dateLang}
                    className={cn('truncate text-xs text-foreground/70', copyOverlaysImage && 'md:text-white/60')}
                  >
                    {dateLabel}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  )
}
