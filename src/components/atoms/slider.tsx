'use client'

import * as React from 'react'
import * as SliderPrimitive from '@radix-ui/react-slider'
import { cn } from '@/utilities/ui'

export type SliderProps = Omit<
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>,
  'value' | 'defaultValue' | 'onValueChange'
> & {
  value: number[]
  onValueChange: (value: number[]) => void
  thumbLabels?: string[]
  getThumbValueText?: (value: number, index: number) => string
}

export const Slider = React.forwardRef<React.ElementRef<typeof SliderPrimitive.Root>, SliderProps>(
  ({ className, value, onValueChange, thumbLabels, getThumbValueText, ...props }, ref) => {
    const resolvedValues = React.useMemo(() => (value.length ? value : [0]), [value])
    const activeThumbIndexRef = React.useRef<number | null>(null)

    const handleValueChange = React.useCallback(
      (nextValues: number[]) => {
        if (nextValues.length < 2 || resolvedValues.length < 2) {
          onValueChange(nextValues)
          return
        }

        const currentMin = resolvedValues[0] ?? nextValues[0] ?? 0
        const currentMax = resolvedValues[1] ?? nextValues[1] ?? currentMin
        const nextMin = nextValues[0] ?? currentMin
        const nextMax = nextValues[1] ?? currentMax
        const activeIndex =
          activeThumbIndexRef.current ?? (Math.abs(nextMin - currentMin) >= Math.abs(nextMax - currentMax) ? 0 : 1)

        const clampedValues =
          activeIndex === 0
            ? ([Math.min(nextMin, currentMax), currentMax] as number[])
            : activeIndex === 1
              ? ([currentMin, Math.max(nextMax, currentMin)] as number[])
              : nextValues

        onValueChange(clampedValues)
      },
      [onValueChange, resolvedValues],
    )

    return (
      <SliderPrimitive.Root
        ref={ref}
        className={cn('relative flex w-full touch-none items-center select-none', className)}
        value={resolvedValues}
        onValueChange={handleValueChange}
        {...props}
      >
        <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-input">
          <SliderPrimitive.Range className="absolute h-full rounded-full bg-primary" />
        </SliderPrimitive.Track>
        {resolvedValues.map((_, index) => (
          <SliderPrimitive.Thumb
            key={index}
            aria-label={thumbLabels?.[index]}
            aria-valuetext={
              getThumbValueText ? getThumbValueText(resolvedValues[index] ?? resolvedValues[0] ?? 0, index) : undefined
            }
            onPointerDown={() => {
              activeThumbIndexRef.current = index
            }}
            onKeyDown={() => {
              activeThumbIndexRef.current = index
            }}
            className="block h-4 w-4 rounded-full border-2 border-primary bg-background shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden"
          />
        ))}
      </SliderPrimitive.Root>
    )
  },
)

Slider.displayName = 'Slider'
