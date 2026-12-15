'use client'

import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'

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

const triggerClassName =
  'group/disclosure pointer-events-auto h-11 max-w-full rounded-md text-popover-foreground hover:bg-transparent hover:text-popover-foreground'

function TriggerLabel({ label }: { label: string }) {
  return (
    <span className="flex min-h-6 items-center gap-1 rounded-md border border-border/70 bg-popover px-2 py-0.5 text-xs leading-4 font-medium whitespace-normal group-hover/disclosure:bg-muted group-aria-expanded/disclosure:bg-muted">
      {label}
      <ChevronDown aria-hidden="true" className="size-3 shrink-0 group-aria-expanded/disclosure:rotate-180" />
    </span>
  )
}

function DisclosureCopy({ display, id }: { display: AiImageDisclosureDisplay; id?: string }) {
  return (
    <div id={id} className="not-prose space-y-2 wrap-anywhere whitespace-pre-line">
      <p>{display.explanation}</p>
      {display.additionalInformation && <p>{display.additionalInformation}</p>}
    </div>
  )
}

export function AiImageDisclosureBadge({
  display,
  className,
  placement = 'responsive',
}: {
  display: AiImageDisclosureDisplay
  className?: string
  placement?: 'responsive' | 'inline' | 'overlay'
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)

  return (
    <div
      className={cn(
        'pointer-events-none relative z-20 text-start',
        placement !== 'inline' && 'md:absolute md:start-3 md:top-0 md:max-w-[calc(100%_-_1.5rem)]',
        placement === 'inline' && 'md:hidden',
        placement === 'overlay' && 'hidden md:block',
        className,
      )}
      lang={display.lang}
    >
      {placement !== 'overlay' && (
        <div className="md:hidden">
          <Button
            size="clear"
            variant="ghost"
            className={triggerClassName}
            aria-label={display.informationLabel}
            aria-controls={`${id}-inline`}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            onKeyDown={(event) => {
              if (expanded && event.key === 'Escape') {
                event.stopPropagation()
                setExpanded(false)
              }
            }}
          >
            <TriggerLabel label={display.label} />
          </Button>
          <div
            id={`${id}-inline`}
            role="region"
            aria-label={display.informationLabel}
            hidden={!expanded}
            className="pointer-events-auto mb-2 max-w-sm rounded-e-md border-s-2 border-border bg-popover px-3 py-2 text-sm leading-5 text-popover-foreground"
          >
            <DisclosureCopy display={display} />
          </div>
        </div>
      )}
      {placement !== 'inline' && (
        <div className="hidden md:block">
          <Popover>
            <PopoverTrigger asChild>
              <Button size="clear" variant="ghost" className={triggerClassName} aria-label={display.informationLabel}>
                <TriggerLabel label={display.label} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              aria-label={display.informationLabel}
              aria-describedby={`${id}-popover`}
              lang={display.lang}
              align="start"
              side="bottom"
              sideOffset={0}
              collisionPadding={12}
              className="hidden max-h-(--radix-popover-content-available-height) w-60 max-w-(--radix-popover-content-available-width) overflow-y-auto p-3 text-sm leading-5 font-normal md:block"
            >
              <DisclosureCopy display={display} id={`${id}-popover`} />
            </PopoverContent>
          </Popover>
        </div>
      )}
    </div>
  )
}
