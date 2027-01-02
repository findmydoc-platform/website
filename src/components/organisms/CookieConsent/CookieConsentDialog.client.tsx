'use client'

import { useId, useRef } from 'react'

import { Button } from '@/components/atoms/button'
import { Checkbox } from '@/components/atoms/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/atoms/dialog'
import { UiLink } from '@/components/molecules/Link'
import { Label } from '@/components/atoms/label'
import type { CookieConsentCategoryKey, CookieConsentCategoryMap, CookieConsentConfig } from '@/features/cookieConsent'
import { revealConsentControl } from './revealConsentControl'

type CookieConsentDialogProps = {
  onClose?: () => void
  open: boolean
  config: CookieConsentConfig
  categoryDrafts: CookieConsentCategoryMap
  onOpenChange: (open: boolean) => void
  onToggleCategory: (key: CookieConsentCategoryKey, checked: boolean) => void
  onCancel: () => void
  onRejectAll: () => void
  onSave: () => void
}

export function CookieConsentDialog({
  open,
  onClose,
  config,
  categoryDrafts,
  onOpenChange,
  onToggleCategory,
  onCancel,
  onRejectAll,
  onSave,
}: CookieConsentDialogProps) {
  const essentialCookieCheckboxId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const actionClassName = 'h-auto min-h-10 w-full px-3 whitespace-normal @lg:w-auto @lg:px-6'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        lang={config.locale}
        closeLabel={config.closeLabel}
        aria-modal="true"
        className="@container max-h-[calc(100dvh-2rem)] w-[calc(100%-min(10vw,2rem))] scroll-p-2 overflow-y-auto overscroll-contain rounded-2xl p-[min(5vw,1.25rem)] wrap-anywhere hyphens-auto sm:max-w-2xl sm:p-6"
        onFocusCapture={revealConsentControl}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          titleRef.current?.focus()
        }}
        onCloseAutoFocus={
          onClose
            ? (event) => {
                event.preventDefault()
                onClose()
              }
            : undefined
        }
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle
            ref={titleRef}
            tabIndex={-1}
            className="pr-8 leading-tight focus-visible:outline-none @max-[12rem]:pt-10 @max-[12rem]:pr-0"
          >
            {config.settings.title}
          </DialogTitle>
          <DialogDescription className="text-foreground">{config.settings.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {config.privacyPolicyHref ? (
            <div className="flex flex-col items-start gap-4 rounded-2xl border border-border/70 bg-muted/25 px-4 py-3 @max-2xs:px-2 @lg:flex-row @lg:justify-between">
              <p className="text-sm text-foreground">{config.privacyPolicyDescription}</p>
              <UiLink
                className="inline-flex max-w-full shrink-0 items-center rounded-full border border-border/70 bg-background px-3 py-1 text-xs font-semibold tracking-wide text-primary transition-colors hover:border-primary/40 hover:bg-primary/5 hover:underline focus-visible:underline"
                href={config.privacyPolicyHref}
                newTab
              >
                {config.privacyPolicyLabel}
              </UiLink>
            </div>
          ) : null}

          {config.imprintLink ? (
            <UiLink
              href={config.imprintLink.href}
              label={config.imprintLink.label}
              className="text-sm text-primary underline"
              newTab
            />
          ) : null}

          <div className="rounded-2xl border border-border/70 bg-muted/30 p-4 @max-2xs:p-2">
            <div className="flex flex-wrap items-start gap-3">
              <Checkbox checked disabled className="mt-1" id={essentialCookieCheckboxId} />
              <div className="flex-1 basis-28 space-y-1">
                <Label className="text-sm font-semibold" htmlFor={essentialCookieCheckboxId}>
                  {config.settings.essentialLabel}
                </Label>
                <p className="text-sm text-foreground">{config.settings.essentialDescription}</p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {config.categories.map((category) => {
              const checkboxId = `cookie-consent-category-${category.key}`
              const checked = categoryDrafts[category.key] ?? false

              return (
                <div key={category.key} className="rounded-2xl border border-border/70 p-4 @max-2xs:p-2">
                  <div className="flex flex-wrap items-start gap-3">
                    <Checkbox
                      checked={checked}
                      id={checkboxId}
                      onCheckedChange={(nextChecked) => {
                        onToggleCategory(category.key, nextChecked === true)
                      }}
                      className="mt-1"
                    />
                    <div className="flex-1 basis-28 space-y-1">
                      <Label className="text-sm font-semibold" htmlFor={checkboxId}>
                        {category.label}
                      </Label>
                      <p className="text-sm text-foreground">{category.description}</p>
                      {category.services && category.services.length > 0 ? (
                        <p className="text-sm text-foreground">{config.serviceScope}</p>
                      ) : null}
                      {category.services?.map((service) => (
                        <div key={service.name} className="space-y-1 border-t border-border/70 pt-3 text-sm">
                          <p className="font-semibold">{service.name}</p>
                          <p className="text-foreground">{service.description}</p>
                          <UiLink className="text-primary underline" href={service.privacyHref} newTab>
                            {service.privacyLabel}
                          </UiLink>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <DialogFooter className="gap-3 border-t border-border/70 pt-1 sm:justify-between sm:space-x-0 @max-lg:flex-col-reverse">
          <Button type="button" variant="ghost" className={actionClassName} onClick={onCancel}>
            {config.settings.cancelLabel}
          </Button>
          <div className="flex flex-col-reverse gap-3 @lg:flex-row">
            <Button type="button" variant="outline" className={actionClassName} onClick={onRejectAll}>
              {config.banner.rejectLabel}
            </Button>
            <Button type="button" variant="primary" className={actionClassName} onClick={onSave}>
              {config.settings.saveLabel}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
