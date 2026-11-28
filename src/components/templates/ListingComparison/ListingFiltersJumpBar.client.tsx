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

export function ListingFiltersJumpBar({ targetId, label = 'Jump to Filter' }: ListingFiltersJumpBarProps) {
  const [isLargeViewport, setIsLargeViewport] = React.useState(false)
  const [isTargetVisible, setIsTargetVisible] = React.useState(true)
  const [isDelayedVisible, setIsDelayedVisible] = React.useState(false)
  const [hasFocus, setHasFocus] = React.useState(false)
  const isVisible = isDelayedVisible || hasFocus
  const [placement, setPlacement] = React.useState<BarPlacement>({
    left: VIEWPORT_MARGIN_PX,
    width: 320,
  })

  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      setIsLargeViewport(false)
      return
    }

    const query = window.matchMedia(LARGE_VIEWPORT_QUERY)
    const updateViewportState = () => {
      setIsLargeViewport(query.matches)
    }

    updateViewportState()
    query.addEventListener('change', updateViewportState)

    return () => {
      query.removeEventListener('change', updateViewportState)
    }
  }, [])

  React.useEffect(() => {
    if (!isLargeViewport) return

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

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsTargetVisible(entry?.isIntersecting ?? true)
      },
      {
        threshold: 0.05,
      },
    )

    observer.observe(target)

    const resizeObserver = new ResizeObserver(() => {
      updatePlacement()
    })
    resizeObserver.observe(target)

    window.addEventListener('resize', updatePlacement)

    return () => {
      observer.disconnect()
      resizeObserver.disconnect()
      window.removeEventListener('resize', updatePlacement)
    }
  }, [isLargeViewport, targetId])

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsDelayedVisible(!isTargetVisible)
    }, VISIBILITY_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [isTargetVisible])

  if (!isLargeViewport || placement.width <= 0) {
    return null
  }

  return (
    <div
      className={cn(
        'fixed top-4 right-auto z-40 hidden transition-all duration-200 ease-out lg:block',
        isVisible ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0',
      )}
      aria-hidden={!isVisible}
      style={{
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
          className="w-full justify-center"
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
