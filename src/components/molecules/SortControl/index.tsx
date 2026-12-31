'use client'

import * as React from 'react'
import { Label } from '@/components/atoms/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/atoms/select'
import { cn } from '@/utilities/ui'

export type SortControlOption<T extends string> = {
  value: T
  label: string
}

export type SortControlProps<T extends string> = {
  value: T
  onValueChange: (value: T) => void
  options: Array<SortControlOption<T>>
  label?: string
  className?: string
  id?: string
}

const SORT_CONTROL_PLACEHOLDER = 'Select sort option'

type SortSelectProps<T extends string> = {
  value: T
  onValueChange: (value: string) => void
  options: Array<SortControlOption<T>>
  id: string
  triggerClassName?: string
  contentClassName?: string
  valueClassName?: string
  placeholder?: string
}

const SortSelect = <T extends string>({
  value,
  onValueChange,
  options,
  id,
  triggerClassName,
  contentClassName,
  valueClassName,
  placeholder = SORT_CONTROL_PLACEHOLDER,
}: SortSelectProps<T>) => (
  <Select value={value} onValueChange={onValueChange}>
    <SelectTrigger id={id} className={cn('w-48', triggerClassName)}>
      <SelectValue className={valueClassName} placeholder={placeholder}>
        {options.find((option) => option.value === value)?.label}
      </SelectValue>
    </SelectTrigger>
    <SelectContent className={contentClassName}>
      {options.map((option) => (
        <SelectItem key={option.value} value={option.value} className="wrap-anywhere max-lg:min-h-11">
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
)

export function SortControl<T extends string>({
  value,
  onValueChange,
  options,
  label = 'Sort',
  className,
  id,
}: SortControlProps<T>) {
  const generatedId = React.useId()
  const controlId = id ?? generatedId
  const optionValues = React.useMemo(() => new Set<T>(options.map((option) => option.value)), [options])
  const handleValueChange = React.useCallback(
    (nextValue: string) => {
      if (optionValues.has(nextValue as T)) {
        onValueChange(nextValue as T)
      }
    },
    [onValueChange, optionValues],
  )
  return (
    <React.Fragment>
      <Label htmlFor={controlId} className="sr-only">
        {label}
      </Label>
      <SortSelect
        value={value}
        onValueChange={handleValueChange}
        options={options}
        id={controlId}
        triggerClassName={cn(
          'h-auto min-h-8 w-52 max-w-full gap-2 rounded-md border border-input bg-muted/50 px-2 py-1 text-left text-sm shadow-xs max-lg:min-h-11 [&>span]:line-clamp-none [&>span]:wrap-anywhere [&>svg]:shrink-0 [&>svg]:opacity-100',
          className,
        )}
        contentClassName="max-h-[calc(var(--radix-select-content-available-height)-0.5rem)] max-w-[var(--radix-select-content-available-width)] rounded-xl"
      />
    </React.Fragment>
  )
}
