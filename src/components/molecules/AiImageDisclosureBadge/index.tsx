'use client'

import { ChevronDown, Info } from 'lucide-react'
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

const imageEndPanelClassName =
  'w-65 rounded-[10px] border-0 bg-[#171513]/[0.86] text-sm leading-[1.45] text-white shadow-none'
const arrowClassName =
  'after:pointer-events-none after:absolute after:end-3.5 after:-bottom-[5px] after:border-x-[5px] after:border-t-[5px] after:border-x-transparent after:border-t-[#171513]/[0.86]'

function TriggerLabel({ label, atImageEnd }: { label: string; atImageEnd: boolean }) {
  const Icon = atImageEnd ? Info : ChevronDown
  return (
    <span
      className={cn(
        'flex items-center whitespace-normal',
        atImageEnd
          ? 'min-h-7 gap-2 rounded-lg bg-white/[0.72] px-[9px] py-[3px] text-[0.8125rem] leading-5 font-normal text-black'
          : 'min-h-6 gap-1 rounded-md border border-border/70 bg-popover px-2 py-0.5 text-xs leading-4 font-medium group-hover/disclosure:bg-muted group-aria-expanded/disclosure:bg-muted',
      )}
    >
      {label}
      <Icon
        aria-hidden="true"
        className={cn('shrink-0', atImageEnd ? 'size-[15px]' : 'size-3 group-aria-expanded/disclosure:rotate-180')}
      />
    </span>
  )
}

function DisclosureCopy({
  display,
  id,
  className,
}: {
  display: AiImageDisclosureDisplay
  id?: string
  className?: string
}) {
  return (
    <div id={id} className={cn('not-prose space-y-2 wrap-anywhere whitespace-pre-line', className)}>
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
  placement?: 'responsive' | 'inline' | 'overlay' | 'bottom-end'
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const atImageEnd = placement === 'bottom-end'
  const triggerClassName = cn(
    'group/disclosure pointer-events-auto h-11 max-w-full rounded-md text-popover-foreground hover:bg-transparent hover:text-popover-foreground',
    atImageEnd &&
      'focus-visible:ring-white focus-visible:ring-offset-transparent [-webkit-tap-highlight-color:transparent]',
  )

  return (
    <div
      className={cn(
        'pointer-events-none relative z-20 text-start',
        atImageEnd && 'mx-6 pb-3 md:absolute md:end-6 md:bottom-[11px] md:mx-0 md:max-w-[calc(100%_-_3rem)] md:pb-0',
        !atImageEnd && placement !== 'inline' && 'md:absolute md:start-3 md:top-0 md:max-w-[calc(100%_-_1.5rem)]',
        placement === 'inline' && 'md:hidden',
        placement === 'overlay' && 'hidden md:block',
        className,
      )}
      lang={display.lang}
    >
      {placement !== 'overlay' && (
        <div className={cn('md:hidden', atImageEnd && 'flex flex-col-reverse items-end gap-0.5')}>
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
            <TriggerLabel label={display.label} atImageEnd={atImageEnd} />
          </Button>
          <div
            id={`${id}-inline`}
            role="region"
            aria-label={display.informationLabel}
            hidden={!expanded}
            className={cn(
              'pointer-events-auto',
              atImageEnd
                ? cn('relative max-w-full px-[13px] py-2.5', imageEndPanelClassName, arrowClassName)
                : 'mb-2 max-w-sm rounded-e-md border-s-2 border-border bg-popover px-3 py-2 text-sm leading-5 text-popover-foreground',
            )}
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
                <TriggerLabel label={display.label} atImageEnd={atImageEnd} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              aria-label={display.informationLabel}
              aria-describedby={`${id}-popover`}
              lang={display.lang}
              align={atImageEnd ? 'end' : 'start'}
              side={atImageEnd ? 'top' : 'bottom'}
              sideOffset={atImageEnd ? 2 : 0}
              collisionPadding={12}
              className={cn(
                'hidden max-h-(--radix-popover-content-available-height) max-w-(--radix-popover-content-available-width) font-normal md:block',
                atImageEnd
                  ? cn('relative p-0 data-[side=bottom]:after:hidden', imageEndPanelClassName, arrowClassName)
                  : 'w-60 overflow-y-auto p-3 text-sm leading-5',
              )}
            >
              <DisclosureCopy
                display={display}
                id={`${id}-popover`}
                className={cn(
                  atImageEnd && 'max-h-(--radix-popover-content-available-height) overflow-y-auto px-[13px] py-2.5',
                )}
              />
            </PopoverContent>
          </Popover>
        </div>
      )}
    </div>
  )
}
