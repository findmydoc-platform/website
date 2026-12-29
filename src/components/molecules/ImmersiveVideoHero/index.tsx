'use client'

import type { StaticImageData } from 'next/image'
import Image from 'next/image'
import { ChevronDown } from 'lucide-react'
import { useCallback, useState, type MouseEvent, type ReactNode } from 'react'

import { Heading } from '@/components/atoms/Heading'
import { Button } from '@/components/atoms/button'
import { Logo } from '@/components/molecules/Logo/Logo'
import { usePrefersReducedMotion } from '@/utilities/use-prefers-reduced-motion'
import { cn } from '@/utilities/ui'

import { fadeToFirstFrame, normalizePlaybackRate } from './logic'

export type ImmersiveVideoHeroProps = {
  className?: string
  contentClassName?: string
  ctaHref?: string
  ctaLabel?: string
  crossfadeMs?: number
  descriptionClassName?: string
  descriptionText?: string
  eyebrowClassName?: string
  eyebrowText?: string
  fallbackImageSrc?: StaticImageData | string
  header?: ReactNode
  headlineClassName?: string
  headlineText?: string
  mediaAlt?: string
  posterSrc?: StaticImageData | string
  requiredLabel?: string
  videoBlurPx?: number
  scrollHintHref?: string
  showScrollArrow?: boolean
  showLogo?: boolean
  subheadlineClassName?: string
  subheadlineText?: string
  useReducedMotionFallback?: boolean
  videoSources?: readonly { src: string; type: string }[]
  playbackRate?: number
}

const mediaClassName = 'absolute inset-0 h-full w-full object-cover object-[68%_center] lg:object-center'

function LoopingVideo({
  crossfadeMs = 0,
  playbackRate,
  sources,
}: {
  crossfadeMs?: number
  playbackRate?: number
  sources: NonNullable<ImmersiveVideoHeroProps['videoSources']>
}) {
  const [unavailable, setUnavailable] = useState(false)
  const attachVideo = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return
      let attached = true
      const rate = normalizePlaybackRate(playbackRate)
      video.defaultPlaybackRate = rate
      video.playbackRate = rate
      const stopFading = fadeToFirstFrame(video, crossfadeMs)
      void video.play().catch(() => {
        if (attached) setUnavailable(true)
      })
      return () => {
        attached = false
        stopFading?.()
        video.pause()
      }
    },
    [crossfadeMs, playbackRate],
  )

  if (unavailable) return null

  return (
    <video
      ref={attachVideo}
      aria-hidden="true"
      className={mediaClassName}
      loop
      muted
      playsInline
      preload="none"
      onError={(event) => {
        if (event.target === event.currentTarget) setUnavailable(true)
      }}
    >
      {sources.map(({ src, type }, index) => (
        <source
          key={src}
          src={src}
          type={type}
          onError={index === sources.length - 1 ? () => setUnavailable(true) : undefined}
        />
      ))}
    </video>
  )
}

export function ImmersiveVideoHero({
  className,
  contentClassName,
  ctaHref,
  ctaLabel,
  crossfadeMs,
  descriptionClassName,
  descriptionText,
  eyebrowClassName,
  eyebrowText,
  fallbackImageSrc,
  header,
  headlineClassName,
  headlineText,
  mediaAlt = 'Immersive video hero',
  posterSrc,
  requiredLabel,
  videoBlurPx,
  scrollHintHref,
  showScrollArrow = false,
  showLogo = true,
  subheadlineClassName,
  subheadlineText,
  useReducedMotionFallback,
  videoSources,
  playbackRate,
}: ImmersiveVideoHeroProps) {
  const prefersReducedMotion = usePrefersReducedMotion(true)
  const showStill = (useReducedMotionFallback ?? true) && prefersReducedMotion
  const imageFallback = posterSrc ?? fallbackImageSrc
  const normalizedBlurPx =
    typeof videoBlurPx === 'number' && Number.isFinite(videoBlurPx) ? Math.min(8, Math.max(0, videoBlurPx)) : 0
  const videoTransformClassName = normalizedBlurPx > 0 ? 'scale-[1.04] transform-gpu' : undefined
  const videoFilterStyle = {
    filter: `blur(calc(${normalizedBlurPx}px + var(--loop-blur, 0px))) brightness(0.82) contrast(1.12) saturate(0.92)`,
  }

  const shouldRenderButton = Boolean(ctaLabel && ctaHref)
  const shouldRenderScrollArrow = showScrollArrow && Boolean(scrollHintHref)

  const handleInPageNavigation = (event: MouseEvent<HTMLAnchorElement>, href?: string) => {
    if (!href?.startsWith('#')) return
    if (event.defaultPrevented) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    const targetId = href.slice(1)
    if (!targetId) return

    const targetElement = document.getElementById(targetId)
    if (!targetElement) return

    event.preventDefault()
    targetElement.focus({ preventScroll: true })

    const startY = window.scrollY
    const targetY = startY + targetElement.getBoundingClientRect().top
    const deltaY = targetY - startY

    if (Math.abs(deltaY) < 1) {
      window.history.replaceState(null, '', href)
      return
    }

    if (prefersReducedMotion) {
      window.scrollTo({ top: targetY, behavior: 'auto' })
      window.history.replaceState(null, '', href)
      return
    }

    const durationMs = 700
    const startTime = performance.now()
    const easeInOutCubic = (progress: number): number =>
      progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2

    const step = (currentTime: number) => {
      const elapsedMs = currentTime - startTime
      const progress = Math.min(elapsedMs / durationMs, 1)
      const easedProgress = easeInOutCubic(progress)

      window.scrollTo({
        top: startY + deltaY * easedProgress,
        behavior: 'auto',
      })

      if (progress < 1) {
        requestAnimationFrame(step)
        return
      }

      window.history.replaceState(null, '', href)
    }

    requestAnimationFrame(step)
  }

  return (
    <div
      data-testid="immersive-video-hero"
      className={cn(
        'relative flex min-h-[max(28rem,74svh)] w-full flex-col overflow-hidden rounded-[38px] border border-white/80 bg-slate-950 shadow-[0_44px_130px_-62px_rgba(2,6,23,0.72)] sm:min-h-[88svh] lg:min-h-[92vh]',
        className,
      )}
    >
      <div
        className={cn('absolute inset-0 max-lg:max-h-[110vw] max-lg:mask-b-from-70%', videoTransformClassName)}
        style={videoFilterStyle}
      >
        {imageFallback ? (
          <Image
            data-testid={showStill ? 'hero-video-reduced-motion-fallback' : undefined}
            src={imageFallback}
            alt={mediaAlt}
            fill
            priority
            unoptimized
            className={mediaClassName}
          />
        ) : null}
        {videoSources?.length && !showStill ? (
          <LoopingVideo
            key={videoSources.map((source) => source.src).join('|')}
            sources={videoSources}
            playbackRate={playbackRate}
            crossfadeMs={posterSrc ? crossfadeMs : 0}
          />
        ) : null}
      </div>

      {!videoSources?.length ? (
        <>
          <div className="absolute inset-0 bg-linear-to-tr from-slate-900/20 via-slate-900/36 to-slate-950/48" />
          <div
            data-testid="hero-video-placeholder"
            className="absolute top-5 right-5 rounded-full border border-white/40 bg-white/18 px-4 py-2 text-xs font-semibold tracking-[0.18em] text-white uppercase backdrop-blur-md"
          >
            {requiredLabel ?? 'Background video unavailable'}
          </div>
        </>
      ) : null}

      <div className="absolute inset-0 bg-linear-to-t from-slate-950/92 via-slate-950/60 to-slate-900/70" />

      {header}

      <div
        className={cn(
          '@container relative z-10 flex flex-1 flex-col items-center justify-center px-[min(1rem,5vw)] pt-16 pb-8 text-center wrap-anywhere sm:px-8 sm:pb-16 lg:px-10',
          contentClassName,
        )}
      >
        {showLogo ? (
          <Logo
            variant="white"
            className="h-9 drop-shadow-[0_10px_24px_rgba(2,6,23,0.45)] sm:h-14"
            loading="eager"
            priority="high"
          />
        ) : null}

        {eyebrowText ? (
          <p
            className={cn(
              'mt-3 text-[11px] font-semibold tracking-[0.14em] text-balance text-white/90 uppercase sm:mt-6 sm:text-xs sm:tracking-[0.22em]',
              eyebrowClassName,
            )}
          >
            {eyebrowText}
          </p>
        ) : null}

        {subheadlineText ? (
          <p
            className={cn(
              'mt-2 max-w-md text-sm leading-5 text-balance text-white/95 sm:mt-4 sm:max-w-3xl sm:text-base sm:leading-6 @max-[14rem]:hyphens-auto',
              subheadlineClassName,
            )}
          >
            {subheadlineText}
          </p>
        ) : null}

        {headlineText ? (
          <Heading
            as="h1"
            align="center"
            size="section"
            variant="white"
            className={cn(
              'mt-4 w-full max-w-5xl text-[clamp(1.5rem,0.5rem+5.75cqi,var(--text-6xl))] leading-[1.14] font-semibold text-balance hyphens-manual [text-shadow:0_8px_28px_rgba(2,6,23,0.58)] @max-[14rem]:hyphens-auto',
              headlineClassName,
            )}
          >
            {headlineText}
          </Heading>
        ) : null}

        {descriptionText ? (
          <p
            className={cn(
              'mt-3 max-w-md text-sm leading-5 text-balance text-white/95 [text-shadow:0_4px_18px_rgba(2,6,23,0.5)] sm:mt-6 sm:max-w-2xl sm:text-lg sm:leading-7 @max-[14rem]:hyphens-auto',
              descriptionClassName,
            )}
          >
            {descriptionText}
          </p>
        ) : null}

        {shouldRenderButton ? (
          <Button
            asChild
            type="button"
            variant="primary"
            size="clear"
            shape="pill"
            hoverEffect="wave"
            className="mt-5 min-h-12 max-w-full px-[min(1.5rem,6vw)] py-3 whitespace-normal sm:mt-8 sm:px-8"
          >
            <a href={ctaHref} onClick={(event) => handleInPageNavigation(event, ctaHref)}>
              {ctaLabel}
            </a>
          </Button>
        ) : null}
      </div>

      {shouldRenderScrollArrow ? (
        <a
          href={scrollHintHref}
          aria-label="Scroll down"
          onClick={(event) => handleInPageNavigation(event, scrollHintHref)}
          className="absolute bottom-2 left-1/2 z-20 hidden size-11 -translate-x-1/2 items-center justify-center rounded-full text-white/85 transition hover:text-white focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-white sm:flex"
        >
          <span className="motion-safe:animate-bounce">
            <ChevronDown className="h-5 w-5" aria-hidden="true" />
          </span>
        </a>
      ) : null}
    </div>
  )
}
