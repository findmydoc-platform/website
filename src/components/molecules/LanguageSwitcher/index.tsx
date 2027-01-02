import Link from '@/components/molecules/Link/NavigationLink'

import { cn } from '@/utilities/ui'

export type LanguageSwitcherOption = {
  href: string
  label: string
  value: string
}

type LanguageSwitcherProps = {
  ariaLabel?: string
  className?: string
  currentValue: string
  options: LanguageSwitcherOption[]
}

export function LanguageSwitcher({
  ariaLabel = 'Language switcher',
  className,
  currentValue,
  options,
}: LanguageSwitcherProps) {
  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        'inline-flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-full border border-white/35 bg-slate-900/38 p-0.5 backdrop-blur-md sm:gap-1 sm:p-1',
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.value === currentValue

        return (
          <Link
            key={option.value}
            href={option.href}
            className={cn(
              'inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-full px-1 text-xs font-semibold tracking-[0.12em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-3 sm:tracking-[0.14em]',
              isActive ? 'bg-white text-slate-900' : 'text-white hover:bg-white/12 focus-visible:bg-white/16',
            )}
            aria-current={isActive ? 'page' : undefined}
          >
            {option.label}
          </Link>
        )
      })}
    </nav>
  )
}
