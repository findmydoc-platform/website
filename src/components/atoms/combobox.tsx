'use client'

import * as React from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'

import { Button } from '@/components/atoms/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/atoms/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'
import { cn } from '@/utilities/ui'

export type ComboboxOption = {
  label: string
  value: string
  keywords?: string[]
}

export type ComboboxProps = {
  options: ComboboxOption[]
  value: string
  onValueChange: (value: string) => void
  placeholder: string
  searchPlaceholder: string
  emptyLabel?: string
  id?: string
  ariaLabel?: string
  ariaLabelledBy?: string
  ariaDescribedBy?: string
  ariaInvalid?: boolean
  searchAriaLabel?: string
  className?: string
  buttonClassName?: string
  contentClassName?: string
  fitViewport?: boolean
  disabled?: boolean
}

export const Combobox: React.FC<ComboboxProps> = ({
  options,
  value,
  onValueChange,
  placeholder,
  searchPlaceholder,
  emptyLabel = 'No results found.',
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  ariaInvalid,
  searchAriaLabel,
  className,
  buttonClassName,
  contentClassName,
  fitViewport = false,
  disabled = false,
}) => {
  const [open, setOpen] = React.useState(false)

  const selected = options.find((opt) => opt.value === value)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          variant="outline"
          className={cn(
            'w-full justify-between aria-invalid:border-destructive/70 aria-invalid:focus-visible:ring-destructive/15',
            buttonClassName,
          )}
          disabled={disabled}
        >
          <span className={cn(!selected && 'text-supporting-foreground')}>{selected?.label ?? placeholder}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className={cn(
          'p-0',
          fitViewport
            ? 'flex max-h-[var(--radix-popover-content-available-height)] w-[max(16rem,var(--radix-popover-trigger-width))] max-w-[var(--radix-popover-content-available-width)] flex-col wrap-anywhere'
            : 'w-[--radix-popover-trigger-width]',
          contentClassName,
        )}
        align="start"
        collisionPadding={fitViewport ? 8 : undefined}
      >
        <Command className={cn(fitViewport && '@container min-h-0 overflow-y-auto overscroll-contain', className)}>
          {fitViewport && (
            <span
              aria-hidden="true"
              className="hidden px-3 pt-1 text-sm leading-tight text-supporting-foreground @max-[14rem]:block"
            >
              {searchPlaceholder}
            </span>
          )}
          <CommandInput
            aria-label={searchAriaLabel ?? searchPlaceholder}
            placeholder={searchPlaceholder}
            className={
              fitViewport ? 'h-auto min-h-[44px] min-w-0 py-1 @max-[14rem]:placeholder:text-transparent' : undefined
            }
          />
          <CommandList
            label={ariaLabel ?? searchAriaLabel ?? searchPlaceholder}
            className={fitViewport ? 'min-h-[44px]' : undefined}
          >
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup className={fitViewport ? 'py-1' : undefined}>
              {options.map((opt) => (
                <CommandItem
                  key={opt.value}
                  className={fitViewport ? 'min-h-11' : undefined}
                  value={opt.value}
                  keywords={opt.keywords ?? [opt.label]}
                  onSelect={(nextValue) => {
                    onValueChange(nextValue === value ? '' : nextValue)
                    setOpen(false)
                  }}
                >
                  <Check
                    className={cn('mr-2 h-4 w-4', opt.value === value ? 'opacity-100' : 'opacity-0')}
                    aria-hidden="true"
                  />
                  {opt.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
