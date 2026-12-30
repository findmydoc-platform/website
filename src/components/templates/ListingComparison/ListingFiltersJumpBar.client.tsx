'use client'

import * as React from 'react'
import { Button } from '@/components/atoms/button'
import { cn } from '@/utilities/ui'

type ListingFiltersJumpBarProps = {
  targetId: string
  label?: string
}

type BarPlacement = {
  left: number
  width: number
}

const VIEWPORT_MARGIN_PX = 16
const VISIBILITY_DELAY_MS = 180
const LARGE_VIEWPORT_QUERY = '(min-width: 1024px)'

function subscribeToDesktopViewport(onChange: () => void) {
  const viewport = window.matchMedia?.(LARGE_VIEWPORT_QUERY)
  viewport?.addEventListener('change', onChange)
  return () => viewport?.removeEventListener('change', onChange)
}

const isDesktopViewport = () => window.matchMedia?.(LARGE_VIEWPORT_QUERY).matches ?? false
const isServerDesktopViewport = () => false

export function ListingFiltersJumpBar({ targetId, label = 'Jump to Filter' }: ListingFiltersJumpBarProps) {
  const isLargeViewport = React.useSyncExternalStore(
    subscribeToDesktopViewport,
    isDesktopViewport,
    isServerDesktopViewport,
  )
  const [isDelayedVisible, setIsDelayedVisible] = React.useState(false)
  const [hasFocus, setHasFocus] = React.useState(false)
  const [contentInset, setContentInset] = React.useState(0)
  const [placement, setPlacement] = React.useState<BarPlacement>({
    left: VIEWPORT_MARGIN_PX,
    width: 320,
  })

  const bindTargetGeometry = React.useCallback(
    (bar: HTMLDivElement | null) => {
      if (!bar || !isLargeViewport) return
      const target = document.getElementById(targetId)
      if (!target) return

      const updatePlacement = () => {
        const rect = target.getBoundingClientRect()
        const width = Math.max(0, Math.round(rect.width))
        const maxLeft = window.innerWidth - width - VIEWPORT_MARGIN_PX
        const nextLeft = Math.min(Math.max(VIEWPORT_MARGIN_PX, Math.round(rect.left)), maxLeft)

        setPlacement((current) => {
          if (current.left === nextLeft && current.width === width) {
            return current
          }

          return {
            left: nextLeft,
            width,
          }
        })
      }

      updatePlacement()

      const distanceFromPageTop = Math.ceil(target.getBoundingClientRect().top + window.scrollY)
      let timer: number | undefined
      const observer = new IntersectionObserver(
        ([entry]) => {
          window.clearTimeout(timer)
          timer = window.setTimeout(
            () => setIsDelayedVisible(Boolean(entry && !entry.isIntersecting && entry.boundingClientRect.bottom <= 0)),
            VISIBILITY_DELAY_MS,
          )
        },
        {
          rootMargin: `0px 0px ${distanceFromPageTop}px 0px`,
        },
      )

      observer.observe(target)

      const resizeObserver = new ResizeObserver(() => {
        updatePlacement()
      })
      resizeObserver.observe(target)

      window.addEventListener('resize', updatePlacement)

      return () => {
        window.clearTimeout(timer)
        observer.disconnect()
        resizeObserver.disconnect()
        window.removeEventListener('resize', updatePlacement)
      }
    },
    [isLargeViewport, targetId],
  )

  const isVisible = placement.width > 0 && (isDelayedVisible || hasFocus)
  React.useLayoutEffect(() => {
    if (!isLargeViewport || !isVisible) return
    const pageContent = document.querySelector('main')
    if (!pageContent) return

    const updateInset = () => setContentInset(Math.max(0, pageContent.getBoundingClientRect().top))
    updateInset()
    window.addEventListener('scroll', updateInset, { passive: true })
    window.addEventListener('resize', updateInset)
    return () => {
      window.removeEventListener('scroll', updateInset)
      window.removeEventListener('resize', updateInset)
    }
  }, [isLargeViewport, isVisible])

  if (!isLargeViewport) return null

  return (
    <div
      ref={bindTargetGeometry}
      className={cn(
        'fixed right-auto z-40 hidden transition-[opacity,translate] duration-200 ease-out lg:block',
        isVisible ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0',
      )}
      aria-hidden={!isVisible}
      style={{
        top: `${contentInset + VIEWPORT_MARGIN_PX}px`,
        left: `${placement.left}px`,
        width: `${placement.width}px`,
      }}
    >
      <div className="rounded-2xl border border-border bg-background p-2 shadow-sm">
        <Button
          type="button"
          tabIndex={isVisible ? 0 : -1}
          onFocus={() => setHasFocus(true)}
          onBlur={() => setHasFocus(false)}
          variant="primary"
          size="sm"
          className="h-auto min-h-8 w-full justify-center wrap-anywhere whitespace-normal"
          hoverEffect="none"
          onClick={() => {
            const target = document.getElementById(targetId)
            if (!target) return
            target.focus({ preventScroll: true })
            const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
            target.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' })
          }}
        >
          {label}
        </Button>
      </div>
    </div>
  )
}
