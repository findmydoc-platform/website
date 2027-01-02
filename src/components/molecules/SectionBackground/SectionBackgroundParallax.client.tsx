'use client'

import { useCallback, type ReactNode } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

import { usePrefersReducedMotion } from '@/utilities/use-prefers-reduced-motion'

gsap.registerPlugin(ScrollTrigger)

export type SectionBackgroundParallaxMode = 'scroll' | 'pointer' | 'both'

export type SectionBackgroundParallaxProps = {
  targetId: string
  mode?: SectionBackgroundParallaxMode
  rangePx?: number
  scale?: number
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

export const SectionBackgroundParallax = ({
  targetId,
  className,
  children,
  mode = 'scroll',
  rangePx = 40,
  scale = 1.06,
}: SectionBackgroundParallaxProps & { className: string; children: ReactNode }) => {
  const prefersReducedMotion = usePrefersReducedMotion()

  const attachParallaxMedia = useCallback(
    (media: HTMLDivElement | null) => {
      const root = media?.parentElement
      if (!media || !root) return

      const setImmediateVars = (xPx: number, yPx: number, nextScale: number) => {
        gsap.set(media, {
          '--fmd-section-bg-x': `${xPx.toFixed(2)}px`,
          '--fmd-section-bg-y': `${yPx.toFixed(2)}px`,
          '--fmd-section-bg-scale': `${nextScale}`,
        })
      }

      if (prefersReducedMotion) {
        setImmediateVars(0, 0, 1)
        return
      }

      gsap.set(media, { '--fmd-section-bg-scale': `${scale}` })

      setImmediateVars(0, 0, scale)
      let scrollTrigger: ScrollTrigger | null = null

      const updateScrollTarget = () => {
        const rect = root.getBoundingClientRect()
        const viewportH = window.innerHeight || 0

        if (!viewportH) return

        const center = rect.top + rect.height / 2
        const normalized = center / viewportH
        const delta = clamp(0.5 - normalized, -0.5, 0.5)

        gsap.set(media, { '--fmd-section-bg-y': `${(delta * rangePx).toFixed(2)}px` })
      }

      const supportsFinePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches ?? false

      const onPointerMove = (event: PointerEvent) => {
        const rect = root.getBoundingClientRect()
        const normalizedX = clamp((event.clientX - rect.left) / rect.width, 0, 1)
        const normalizedY = clamp((event.clientY - rect.top) / rect.height, 0, 1)

        gsap.to(media, {
          '--fmd-section-bg-x': `${((normalizedX - 0.5) * rangePx).toFixed(2)}px`,
          '--fmd-section-bg-y': `${((normalizedY - 0.5) * rangePx).toFixed(2)}px`,
          duration: 0.35,
          ease: 'power2.out',
        })
      }

      const onPointerLeave = () => {
        gsap.to(media, {
          '--fmd-section-bg-x': '0px',
          '--fmd-section-bg-y': '0px',
          duration: 0.4,
          ease: 'power2.out',
        })
      }

      const wantsScroll = mode === 'scroll' || mode === 'both'
      const wantsPointer = (mode === 'pointer' || mode === 'both') && supportsFinePointer

      if (wantsScroll) {
        updateScrollTarget()
        scrollTrigger = ScrollTrigger.create({
          trigger: root,
          start: 'top bottom',
          end: 'bottom top',
          onUpdate: updateScrollTarget,
        })
      }

      if (wantsPointer) {
        root.addEventListener('pointermove', onPointerMove)
        root.addEventListener('pointerleave', onPointerLeave)
      }

      return () => {
        if (wantsScroll) {
          scrollTrigger?.kill()
        }

        if (wantsPointer) {
          root.removeEventListener('pointermove', onPointerMove)
          root.removeEventListener('pointerleave', onPointerLeave)
        }

        gsap.killTweensOf(media)
      }
    },
    [mode, prefersReducedMotion, rangePx, scale],
  )

  return (
    <div ref={attachParallaxMedia} className={className} data-section-background-media={targetId}>
      {children}
    </div>
  )
}
