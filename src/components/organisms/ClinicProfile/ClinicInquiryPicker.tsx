'use client'

import * as React from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/atoms/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'

type Option = { id: string; name: string; keywords?: string[]; detail?: string; trailing?: string }
type Props = {
  id: string
  label: string
  options: Option[]
  value: string
  describedBy: string
  invalid: boolean
  onChange: (value: string) => void
}

export const ClinicInquiryPicker = React.forwardRef<HTMLButtonElement, Props>(function ClinicInquiryPicker(
  { id, label, options, value, describedBy, invalid, onChange },
  ref,
) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const search = React.useRef<HTMLInputElement>(null)
  const selected = options.find((option) => option.id === value)
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setQuery('')
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={ref}
          id={id}
          type="button"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          variant="outline"
          className="h-12 w-full justify-between rounded-full border-primary/45 px-4 text-left text-sm whitespace-normal"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {selected ? (
              <Check
                aria-hidden="true"
                data-clinic-choice={label.toLowerCase()}
                className="size-3 shrink-0 text-primary"
              />
            ) : null}
            <span className="truncate">{selected?.name || `Select a ${label.toLowerCase()}`}</span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={16}
        className="max-h-[min(360px,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          search.current?.focus()
        }}
      >
        <Command>
          <div className="relative">
            <CommandInput
              ref={search}
              aria-label={`Search ${label.toLowerCase()} options`}
              placeholder={`Search ${label.toLowerCase()}s`}
              value={query}
              onValueChange={setQuery}
            />
            {query ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-1 right-1 size-9"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('')
                  search.current?.focus()
                }}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <CommandList className="max-h-[min(290px,calc(var(--radix-popover-content-available-height)-70px))]">
            <CommandEmpty>No matching options.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.id}
                  value={option.id}
                  aria-label={option.name}
                  aria-description={[option.detail, option.trailing].filter(Boolean).join(', ') || undefined}
                  keywords={[option.name, ...(option.keywords || [])]}
                  className="min-h-11 gap-2 px-3 py-2"
                  onSelect={() => {
                    onChange(option.id)
                    setOpen(false)
                  }}
                >
                  <Check
                    aria-hidden="true"
                    className={`mr-2 size-4 ${option.id === value ? 'opacity-100' : 'opacity-0'}`}
                  />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block">{option.name}</span>
                    {option.detail ? <span className="block text-xs text-secondary/75">{option.detail}</span> : null}
                  </span>
                  {option.trailing ? (
                    <span className="shrink-0 text-xs text-secondary/75">{option.trailing}</span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
})
