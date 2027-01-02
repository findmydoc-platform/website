'use client'

import {
  AiImageDisclosureFrame,
  type AiImageDisclosureFrameProps,
} from '@findmydoc-platform/payload-ai-image-disclosure/react'
import { useCallback } from 'react'

import { COOKIE_CONSENT_CHANGE_EVENT } from '@/features/cookieConsent/constants'
import { cn } from '@/utilities/ui'

import styles from './HeroImageDisclosureFrame.module.css'

const CONTROL_GAP = 8

export function HeroImageDisclosureFrame({ className, ...props }: Omit<AiImageDisclosureFrameProps, 'layout'>) {
  const hasDisclosure = Boolean(props.display)

  const observeDisclosure = useCallback(
    (root: HTMLDivElement | null) => {
      const frame = root?.firstElementChild
      const badge = frame?.querySelector<HTMLElement>('[data-ai-image-disclosure-badge]')
      if (!hasDisclosure || !frame || !badge) return

      const search = frame.querySelector('[data-hero-search] form')
      let cookieLauncher: Element | null = null
      let shift = 0
      let animationFrame = 0

      const update = () => {
        animationFrame = 0
        const launcher = document.querySelector('[data-floating-cookie-settings]')
        if (launcher !== cookieLauncher) {
          if (cookieLauncher) observer.unobserve(cookieLauncher)
          if (launcher) observer.observe(launcher)
          cookieLauncher = launcher
        }

        const bounds = badge.getBoundingClientRect()
        const restingTop = bounds.top - shift
        const restingBottom = bounds.bottom - shift
        const controls = [cookieLauncher, search]
          .flatMap((element) => (element ? [element.getBoundingClientRect()] : []))
          .filter((rect) => rect.width > 0 && rect.height > 0)
          .sort((a, b) => b.bottom - a.bottom)
        let nextShift = 0

        for (const control of controls) {
          if (bounds.right <= control.left || bounds.left >= control.right) continue
          if (restingTop + nextShift >= control.bottom || restingBottom + nextShift + CONTROL_GAP <= control.top) {
            continue
          }
          nextShift = control.top - CONTROL_GAP - restingBottom
        }

        const roomAbove = Math.max(0, restingTop - frame.getBoundingClientRect().top)
        const safeShift = Math.round(Math.max(nextShift, -roomAbove))
        if (safeShift !== shift) {
          shift = safeShift
          badge.style.setProperty('--hero-disclosure-shift', `${shift}px`)
        }
      }

      const schedule = () => {
        if (!animationFrame) animationFrame = requestAnimationFrame(update)
      }
      const observer = new ResizeObserver(schedule)

      observer.observe(frame)
      observer.observe(badge)
      if (search) observer.observe(search)
      window.addEventListener('scroll', schedule, { passive: true })
      window.addEventListener('resize', schedule)
      window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, schedule)
      window.visualViewport?.addEventListener('resize', schedule)
      window.visualViewport?.addEventListener('scroll', schedule)
      schedule()

      return () => {
        cancelAnimationFrame(animationFrame)
        observer.disconnect()
        window.removeEventListener('scroll', schedule)
        window.removeEventListener('resize', schedule)
        window.removeEventListener(COOKIE_CONSENT_CHANGE_EVENT, schedule)
        window.visualViewport?.removeEventListener('resize', schedule)
        window.visualViewport?.removeEventListener('scroll', schedule)
        badge.style.removeProperty('--hero-disclosure-shift')
      }
    },
    [hasDisclosure],
  )

  return (
    <div ref={observeDisclosure}>
      <AiImageDisclosureFrame {...props} className={cn(styles.fullBleed, className)} layout="hero" />
    </div>
  )
}
