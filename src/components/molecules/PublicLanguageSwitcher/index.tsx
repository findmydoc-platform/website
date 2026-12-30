'use client'

import { Check, ChevronDown } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/atoms/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/atoms/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'

type LanguageOption = {
  locale: string
  name: string
  unavailable: string
  unavailableLocale?: string
  href?: string
}

type PublicLanguageSwitcherProps = {
  locale: string
  label: string
  options: LanguageOption[]
  confirmation: {
    title: string
    description: string
    stay: string
    confirm: string
    close: string
  }
  requiresConfirmation?: () => boolean
  onMenuOpenChange?: (open: boolean) => void
  onConfirm: (href: string) => void
  renderLink: (option: LanguageOption & { href: string }, shouldNavigate: () => boolean) => ReactNode
}

export function PublicLanguageSwitcher({
  locale,
  label,
  options,
  confirmation,
  requiresConfirmation,
  onMenuOpenChange,
  onConfirm,
  renderLink,
}: PublicLanguageSwitcherProps) {
  const [open, setOpen] = useState(false)
  const [pendingHref, setPendingHref] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const optionsPanel = useRef<HTMLDivElement>(null)
  const stay = useRef<HTMLButtonElement>(null)

  function changeMenuOpen(next: boolean) {
    setOpen(next)
    onMenuOpenChange?.(next)
  }

  return (
    <>
      <Popover open={open} onOpenChange={changeMenuOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={trigger}
            type="button"
            lang={locale}
            variant="ghost"
            hoverEffect="none"
            aria-label={`${label}, ${locale.toUpperCase()}`}
            className="min-h-11 min-w-11 gap-0.5 px-1 font-bold text-foreground sm:gap-1 sm:px-2"
          >
            {locale.toUpperCase()}
            <ChevronDown aria-hidden className="size-[14px]" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          ref={optionsPanel}
          aria-label={label}
          lang={locale}
          align="center"
          sideOffset={8}
          className="max-h-[var(--radix-popover-content-available-height)] w-48 max-w-[var(--radix-popover-content-available-width)] overflow-y-auto overscroll-contain p-1 wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
          onOpenAutoFocus={(event) => {
            const panel = optionsPanel.current
            if (!panel) return

            event.preventDefault()
            const initialFocus = panel.querySelector<HTMLAnchorElement>('a[href]') ?? panel
            initialFocus.focus()
          }}
          onCloseAutoFocus={(event) => {
            if (pendingHref) event.preventDefault()
          }}
        >
          <ul aria-live="polite">
            {options.map((option) => (
              <li key={option.locale} lang={option.locale} aria-current={option.locale === locale ? true : undefined}>
                {option.locale === locale ? (
                  <span className="flex min-h-11 items-center justify-between gap-2 rounded-sm px-3 text-sm font-semibold">
                    {option.name}
                    <Check aria-hidden className="size-4" />
                  </span>
                ) : option.href ? (
                  renderLink({ ...option, href: option.href }, () => {
                    changeMenuOpen(false)
                    if (!requiresConfirmation?.()) return true

                    setPendingHref(option.href ?? null)
                    return false
                  })
                ) : (
                  <div aria-disabled="true" className="px-3 py-2 text-sm">
                    <p className="font-medium">{option.name}</p>
                    <p className="mt-1 text-xs leading-5" lang={option.unavailableLocale}>
                      {option.unavailable}
                    </p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      <Dialog open={pendingHref !== null} onOpenChange={(nextOpen) => !nextOpen && setPendingHref(null)}>
        <DialogContent
          lang={locale}
          aria-modal={true}
          closeLabel={confirmation.close}
          className="@container/language max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-sm grid-cols-1 overflow-y-auto overscroll-contain rounded-lg p-[16px] wrap-anywhere sm:p-6"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            stay.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            trigger.current?.focus()
          }}
        >
          <DialogHeader className="text-left @max-[13rem]/language:pt-12">
            <DialogTitle className="@min-[13rem]/language:pr-10">{confirmation.title}</DialogTitle>
            <DialogDescription className="text-supporting-foreground">{confirmation.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button
              ref={stay}
              type="button"
              variant="outline"
              className="h-auto min-h-11 px-3 whitespace-normal"
              onClick={() => setPendingHref(null)}
            >
              {confirmation.stay}
            </Button>
            <Button
              type="button"
              className="h-auto min-h-11 px-3 whitespace-normal"
              onClick={() => {
                if (!pendingHref) return
                onConfirm(pendingHref)
                setPendingHref(null)
              }}
            >
              {confirmation.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
