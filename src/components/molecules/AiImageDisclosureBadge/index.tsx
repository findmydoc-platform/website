'use client'

import { Info } from 'lucide-react'
import { useId } from 'react'

import { Button } from '@/components/atoms/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'
import { cn } from '@/utilities/ui'

export type AiImageDisclosureDisplay = {
  label: string
  informationLabel: string
  explanation: string
  additionalInformation?: string
  lang: string
}

export function AiImageDisclosureBadge({
  display,
  className,
}: {
  display: AiImageDisclosureDisplay
  className?: string
}) {
  const explanationId = useId()

  return (
    <div
      className={cn(
        'absolute start-3 top-3 z-20 flex max-w-[calc(100%_-_1.5rem)] items-center gap-1 rounded-xl border border-border bg-popover ps-3 text-sm font-semibold text-popover-foreground shadow-sm',
        className,
      )}
      lang={display.lang}
    >
      <span className="min-w-0 wrap-anywhere">{display.label}</span>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11 shrink-0 rounded-lg focus-visible:ring-offset-0 focus-visible:ring-inset"
            aria-label={display.informationLabel}
          >
            <Info aria-hidden="true" className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={display.informationLabel}
          aria-describedby={explanationId}
          lang={display.lang}
          align="start"
          side="bottom"
          sideOffset={8}
          collisionPadding={12}
          className="max-h-(--radix-popover-content-available-height) max-w-(--radix-popover-content-available-width) overflow-y-auto text-sm font-normal"
        >
          <div id={explanationId} className="space-y-2 wrap-anywhere whitespace-pre-line">
            <p>{display.explanation}</p>
            {display.additionalInformation && <p>{display.additionalInformation}</p>}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
