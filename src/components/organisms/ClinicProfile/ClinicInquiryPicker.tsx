'use client'

import * as React from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/atoms/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'
import { ClinicMatchContext, ClinicMatchFilter } from './ClinicMatchFilter'
import { matchesClinicSearch } from './clinicProfileDisplay'
import { useClinicProfileCopy } from './clinicProfileCopy'

type Option = { id: string; name: string; keywords?: string[]; detail?: string; trailing?: string }
type Props = {
  id: string
  kind: 'doctor' | 'treatment'
  label: string
  options: Option[]
  value: string
  describedBy: string
  invalid: boolean
  onChange: (value: string) => void
}

const PICKER_PADDING = 16
const PICKER_OFFSET = 4
const PICKER_OPTION_SPACE = PICKER_PADDING + PICKER_OFFSET + 48 + 44 + 10

function makeRoomForOptions(trigger: HTMLButtonElement) {
  const rect = trigger.getBoundingClientRect()
  const viewport = window.visualViewport
  const top = viewport?.offsetTop ?? 0
  const height = viewport?.height ?? window.innerHeight
  const above = rect.top - top
  const below = top + height - rect.bottom
  if (above >= 60 && below >= 0 && Math.max(above, below) >= PICKER_OPTION_SPACE) return

  const target = Math.max(PICKER_OPTION_SPACE, (height - rect.height) / 2)
  window.scrollBy({ top: above - target, behavior: 'instant' })
}

function PickerResults({
  label,
  search,
  children,
}: {
  label: string
  search: React.RefObject<HTMLInputElement | null>
  children: React.ReactNode
}) {
  const list = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const input = search.current
    const results = list.current
    if (!input || !results) return

    const syncActiveOption = () => {
      const option = results.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      const activeId = option?.id || null
      if (activeId !== input.getAttribute('aria-activedescendant')) {
        if (activeId) input.setAttribute('aria-activedescendant', activeId)
        else input.removeAttribute('aria-activedescendant')
      }
      return option
    }
    const revealActiveOption = () => {
      const option = syncActiveOption()
      if (!option || !results.clientHeight) return
      const top = results.getBoundingClientRect().top + results.clientTop
      const bottom = top + results.clientHeight
      const bounds = option.getBoundingClientRect()
      if (bounds.top < top || bounds.height > results.clientHeight) results.scrollTop += bounds.top - top
      else if (bounds.bottom > bottom) results.scrollTop += bounds.bottom - bottom
    }
    const optionsObserver = new MutationObserver(syncActiveOption)
    optionsObserver.observe(results, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-selected'],
    })
    optionsObserver.observe(input, { attributes: true, attributeFilter: ['aria-activedescendant'] })
    const sizeObserver = new ResizeObserver(revealActiveOption)
    sizeObserver.observe(results)
    revealActiveOption()
    return () => {
      sizeObserver.disconnect()
      optionsObserver.disconnect()
    }
  }, [search])

  return (
    <CommandList ref={list} label={label} className="max-h-none min-h-0 overscroll-contain">
      {children}
    </CommandList>
  )
}

export const ClinicInquiryPicker = React.forwardRef<HTMLButtonElement, Props>(function ClinicInquiryPicker(
  { id, kind, label, options, value, describedBy, invalid, onChange },
  ref,
) {
  const copy = useClinicProfileCopy()
  const filter = React.useContext(ClinicMatchContext)[kind]
  const disabled = (id: string) => kind === 'doctor' && Boolean(filter && !filter.matches(id))
  const visible = filter && !filter.expanded ? options.filter((item) => filter.matches(item.id)) : options
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const matches = query
    ? visible.filter((item) => matchesClinicSearch([item.name, ...(item.keywords ?? [])], query, copy.locale))
    : visible
  const [active, setActive] = React.useState('')
  const trigger = React.useRef<HTMLButtonElement>(null)
  const search = React.useRef<HTMLInputElement>(null)
  const selected = options.find((option) => option.id === value)
  const searchLabel = kind === 'doctor' ? copy.inquiry.searchDoctorOptions : copy.inquiry.searchTreatmentOptions
  const searchPlaceholder = kind === 'doctor' ? copy.directory.searchDoctorOptions : copy.listing.searchTreatments
  React.useImperativeHandle(ref, () => trigger.current!, [])

  const observeViewport = React.useCallback((content: HTMLDivElement | null) => {
    if (!content) return
    const viewport = window.visualViewport
    const resize = () => {
      if (trigger.current) makeRoomForOptions(trigger.current)
    }
    const revealResults = () => {
      const input = search.current
      if (!input || input !== document.activeElement || content.scrollHeight <= content.clientHeight) return
      content.scrollTop += input.getBoundingClientRect().top - content.getBoundingClientRect().top - content.clientTop
    }
    const observer = new ResizeObserver(revealResults)
    observer.observe(content)
    content.addEventListener('focusin', revealResults)
    window.addEventListener('resize', resize)
    viewport?.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      content.removeEventListener('focusin', revealResults)
      window.removeEventListener('resize', resize)
      viewport?.removeEventListener('resize', resize)
    }
  }, [])

  const updateQuery = (next: string) => {
    setQuery(next)
    setActive('')
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          if (trigger.current) makeRoomForOptions(trigger.current)
          setQuery('')
          setActive(selected?.id || visible.find((item) => !disabled(item.id))?.id || '')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={trigger}
          id={id}
          type="button"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          variant="outline"
          className={`h-auto min-h-12 w-full justify-between rounded-full border-border px-3.5 text-left text-[13px] whitespace-normal text-secondary aria-invalid:border-destructive/70 motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none ${selected ? 'bg-primary/5 hover:bg-primary/5' : 'bg-transparent hover:bg-transparent'}`}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {selected ? (
              <Check aria-hidden="true" data-clinic-choice={kind} className="size-3 shrink-0 text-primary" />
            ) : null}
            <span className={`min-w-0 [overflow-wrap:anywhere] ${selected ? 'font-semibold' : ''}`}>
              {selected?.name || (kind === 'doctor' ? copy.form.doctorPlaceholder : copy.form.treatmentPlaceholder)}
            </span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={observeViewport}
        aria-label={searchLabel}
        align="start"
        collisionPadding={PICKER_PADDING}
        sideOffset={PICKER_OFFSET}
        className="flex max-h-[min(360px,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] flex-col overflow-y-auto overscroll-contain rounded-2xl border-primary/20 p-0 shadow-[0_12px_36px_rgb(7_0_76/0.13)]"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          search.current?.focus({ preventScroll: true })
        }}
      >
        {filter && <ClinicMatchFilter filter={filter} picker onToggle={() => setActive('')} />}
        <span className="sr-only" role="status" aria-atomic="true">
          {!matches.length
            ? copy.inquiry.noOptions
            : matches.every((item) => disabled(item.id))
              ? copy.directory.incompatibleDoctor
              : null}
        </span>
        <Command
          filter={(_, query, keywords) => Number(matchesClinicSearch(keywords ?? [], query, copy.locale))}
          value={active}
          onValueChange={setActive}
          className="h-auto min-h-32"
        >
          <div className="relative shrink-0">
            <CommandInput
              ref={search}
              aria-label={searchLabel}
              placeholder={searchPlaceholder}
              value={query}
              onValueChange={updateQuery}
            />
            {query ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-1 right-1 size-9 hover:bg-transparent hover:text-primary-hover motion-reduce:transition-none"
                aria-label={copy.directory.clearSearch}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.stopPropagation()
                }}
                onClick={() => {
                  updateQuery('')
                  search.current?.focus({ preventScroll: true })
                }}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <PickerResults label={label} search={search}>
            <CommandEmpty>{copy.inquiry.noOptions}</CommandEmpty>
            <CommandGroup className="p-1.5">
              {visible.map((option) => (
                <CommandItem
                  key={option.id}
                  value={option.id}
                  disabled={disabled(option.id)}
                  lang={copy.locale}
                  aria-label={option.name}
                  aria-description={
                    [option.detail, option.trailing, disabled(option.id) && copy.directory.incompatibleDoctor]
                      .filter(Boolean)
                      .join(', ') || undefined
                  }
                  keywords={[option.name, ...(option.keywords || [])]}
                  className={`min-h-[50px] cursor-pointer items-start gap-2 rounded-[9px] px-2 py-2.5 text-secondary data-[disabled=true]:opacity-100 data-[selected=true]:bg-primary/8 data-[selected=true]:text-secondary ${option.id === value ? 'bg-primary/5' : ''}`}
                  onSelect={() => {
                    onChange(option.id)
                    setOpen(false)
                  }}
                >
                  <Check
                    aria-hidden="true"
                    className={`mt-0.5 size-4 text-primary-hover ${option.id === value ? 'visible' : 'invisible'}`}
                  />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block text-sm font-semibold">{option.name}</span>
                    {option.detail || option.trailing ? (
                      <span className="mt-0.5 block text-xs text-foreground/80">
                        {[option.detail, option.trailing].filter(Boolean).join(' · ')}
                      </span>
                    ) : null}
                    {disabled(option.id) && (
                      <span className="mt-1 block text-xs text-foreground/80">{copy.directory.incompatibleDoctor}</span>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </PickerResults>
        </Command>
      </PopoverContent>
    </Popover>
  )
})
