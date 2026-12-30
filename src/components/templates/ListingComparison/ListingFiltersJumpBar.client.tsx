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
  const [besideFilters, setBesideFilters] = React.useState(false)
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
    const target = document.getElementById(targetId)
    const pageContent = document.querySelector('main')
    if (!target || !pageContent) return

    const updateInset = () => {
      const inset = Math.max(0, pageContent.getBoundingClientRect().top)
      const bounds = target.getBoundingClientRect()
      setContentInset(inset)
      setBesideFilters(
        bounds.bottom > 0 && bounds.top < inset + Number.parseFloat(getComputedStyle(target).scrollMarginTop),
      )
    }
    updateInset()
    window.addEventListener('scroll', updateInset, { passive: true })
    window.addEventListener('resize', updateInset)
    return () => {
      window.removeEventListener('scroll', updateInset)
      window.removeEventListener('resize', updateInset)
    }
  }, [isLargeViewport, isVisible, targetId])

  if (!isLargeViewport) return null

  return (
    <div
      ref={bindTargetGeometry}
      className={cn(
        'fixed right-auto z-40 hidden transition-[opacity,translate] duration-200 ease-out focus-within:transition-none motion-reduce:transition-none lg:block',
        isVisible ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0',
      )}
      aria-hidden={!isVisible}
      style={{
        top: `${contentInset + VIEWPORT_MARGIN_PX}px`,
        left: besideFilters ? '0.5rem' : `${placement.left}px`,
        width: besideFilters ? '2rem' : `${placement.width}px`,
      }}
    >
      <div className={cn(!besideFilters && 'rounded-2xl border border-border bg-background p-2 shadow-sm')}>
        <Button
          type="button"
          tabIndex={isVisible ? 0 : -1}
          onFocus={() => setHasFocus(true)}
          onBlur={() => setHasFocus(false)}
          variant="primary"
          size="sm"
          className={cn(
            'h-auto min-h-8 w-full justify-center wrap-anywhere whitespace-normal',
            besideFilters && 'rotate-180 px-3 py-0 [writing-mode:vertical-rl]',
          )}
          hoverEffect="none"
          onClick={() => {
            const target = document.getElementById(targetId)
            if (!target) return
            target.scrollIntoView({ behavior: 'instant', block: 'start' })
            target.focus({ preventScroll: true })
          }}
        >
          {label}
        </Button>
      </div>
    </div>
  )
}
