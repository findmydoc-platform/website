'use client'

import * as React from 'react'
import { Expand, MapPin, Minus, Plus } from 'lucide-react'
import { Button, buttonVariants } from '@/components/atoms/button'
import { cn } from '@/utilities/ui'

export type ClinicLocationMapPlacementProps = {
  coordinates: { lat: number; lng: number }
  clinicName: string
  className?: string
  onExpand?: React.MouseEventHandler<HTMLButtonElement>
  expandRef?: React.Ref<HTMLButtonElement>
}

export type ClinicLocationMapCopy = {
  region: string
  scope: string
  viewLocation: string
  loading: string
  loadFailed: string
  retry: string
  zoom: string
  zoomIn: string
  zoomOut: string
  zoomStatus: string
}

export type ClinicLocationMapStatus = 'loading' | 'ready' | 'error'

type ClinicLocationMapProps = Omit<ClinicLocationMapPlacementProps, 'coordinates'> & {
  copy: ClinicLocationMapCopy
  viewport: React.ReactNode
  showCenterMarker?: boolean
  attribution?: React.ReactNode
  status: ClinicLocationMapStatus
  zoom: number
  minZoom: number
  maxZoom: number
  onZoom: (step: number) => void
  onRetry: () => void
}

export function ClinicLocationMap({
  copy,
  className,
  onExpand,
  expandRef,
  viewport,
  showCenterMarker = true,
  attribution,
  status,
  zoom,
  minZoom,
  maxZoom,
  onZoom,
  onRetry,
}: ClinicLocationMapProps) {
  const viewportInteractive = !onExpand && status === 'ready'
  const region = React.useRef<HTMLDivElement>(null)
  const expandPointer = React.useRef<{ x: number; y: number } | null>(null)

  return (
    <div
      ref={region}
      role="region"
      aria-label={copy.region}
      tabIndex={-1}
      className={cn(
        'relative isolate grid grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-3xl bg-muted outline-offset-[-5px] focus-visible:outline-2 focus-visible:outline-primary',
        onExpand && 'touch-pan-y',
        className,
      )}
    >
      <div
        aria-hidden={!viewportInteractive || undefined}
        className={cn(
          'relative z-0 min-w-0 overflow-hidden',
          !viewportInteractive && 'pointer-events-none',
          status !== 'ready' && 'invisible',
        )}
      >
        {viewport}
      </div>
      {status !== 'ready' ? (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 z-40 row-[1/2] grid place-content-center text-center text-sm text-foreground"
        >
          {status === 'loading' ? (
            copy.loading
          ) : (
            <>
              {copy.loadFailed}
              <Button
                type="button"
                variant="link"
                className="pointer-events-auto min-h-11 justify-center"
                onClick={(event) => {
                  if (event.currentTarget === document.activeElement) region.current?.focus({ preventScroll: true })
                  onRetry()
                }}
              >
                {copy.retry}
              </Button>
            </>
          )}
        </div>
      ) : showCenterMarker ? (
        <MapPin
          aria-hidden="true"
          strokeWidth={1.5}
          className="pointer-events-none absolute top-1/2 left-1/2 row-[1/2] size-[42px] -translate-x-1/2 -translate-y-full fill-primary text-white drop-shadow-md"
        />
      ) : null}
      {onExpand ? (
        <button
          ref={expandRef}
          type="button"
          aria-haspopup="dialog"
          className="group absolute inset-0 z-20 row-[1/2] cursor-pointer rounded-[inherit] outline-offset-[-5px] focus-visible:outline-2 focus-visible:outline-primary"
          onPointerDown={(event) => {
            expandPointer.current = { x: event.clientX, y: event.clientY }
          }}
          onClick={(event) => {
            const start = expandPointer.current
            expandPointer.current = null
            if (event.detail && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return
            onExpand(event)
          }}
        >
          <span
            className={cn(
              buttonVariants({ variant: 'secondary', size: 'lg', shape: 'pill' }),
              'pointer-events-none absolute right-3 bottom-16 gap-3 group-hover:border-primary group-hover:bg-[color-mix(in_srgb,var(--primary)_6%,var(--card))] motion-reduce:transition-none min-[600px]:right-5 min-[600px]:bottom-10',
            )}
          >
            {copy.viewLocation} <Expand aria-hidden="true" strokeWidth={1.7} className="size-[18px] shrink-0" />
          </span>
        </button>
      ) : (
        <span className="pointer-events-none absolute top-3 left-3 z-20 rounded-lg bg-card px-2.5 py-1.5 text-xs font-medium text-secondary shadow-sm sm:top-4 sm:left-4">
          {copy.scope}
        </span>
      )}
      <div
        role="group"
        aria-label={copy.zoom}
        className="absolute top-3 right-3 z-30 flex flex-col divide-y divide-border rounded-xl border border-border bg-card text-secondary shadow-sm sm:top-4 sm:right-4"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 rounded-b-none hover:bg-primary/5 hover:text-primary aria-disabled:pointer-events-none aria-disabled:opacity-50"
          aria-label={copy.zoomIn}
          aria-disabled={zoom === maxZoom}
          onClick={() => {
            if (zoom < maxZoom) onZoom(1)
          }}
        >
          <Plus aria-hidden="true" className="size-[19px]" strokeWidth={1.7} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 rounded-t-none hover:bg-primary/5 hover:text-primary aria-disabled:pointer-events-none aria-disabled:opacity-50"
          aria-label={copy.zoomOut}
          aria-disabled={zoom === minZoom}
          onClick={() => {
            if (zoom > minZoom) onZoom(-1)
          }}
        >
          <Minus aria-hidden="true" className="size-[19px]" strokeWidth={1.7} />
        </Button>
      </div>
      <span className="sr-only" role="status">
        {copy.zoomStatus}
      </span>
      {attribution ? (
        <span className="bg-card px-6 py-1 text-right text-[10px] leading-normal wrap-anywhere text-foreground">
          {attribution}
        </span>
      ) : null}
    </div>
  )
}
