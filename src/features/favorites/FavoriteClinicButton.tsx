'use client'

import * as React from 'react'
import Link from 'next/link'
import { Heart } from 'lucide-react'

import { Button } from '@/components/atoms/button'
import { cn } from '@/utilities/ui'
import { useFavoriteClinic, type FavoriteClinicButtonApi, type FavoriteClinicButtonChange } from './useFavoriteClinic'

export type { FavoriteClinicButtonApi, FavoriteClinicButtonChange } from './useFavoriteClinic'

type FavoriteClinicButtonVariant = 'compact' | 'hero' | 'icon' | 'list'

export type FavoriteClinicButtonProps = {
  clinicId: number
  initialFavoriteId?: number | null
  isPatient: boolean
  loginHref: string
  variant?: FavoriteClinicButtonVariant
  savedLabel?: string
  unsavedLabel?: string
  pendingLabel?: string
  removingLabel?: string
  buttonAriaLabel?: string
  savedAriaLabel?: string
  unsavedAriaLabel?: string
  pendingAriaLabel?: string
  removingAriaLabel?: string
  reauthenticateLabel?: string
  lang?: string
  feedback?: { error: string; saved: string; removed: string }
  showIcon?: boolean
  className?: string
  favoriteApi?: FavoriteClinicButtonApi
  onFavoriteChange?: (change: FavoriteClinicButtonChange) => void
}

const VARIANT_CLASSNAMES: Record<FavoriteClinicButtonVariant, string> = {
  compact: 'h-12 w-full gap-2 px-4 text-sm font-semibold md:h-10',
  hero: 'h-12 w-full gap-2 px-5 text-sm font-semibold sm:w-auto',
  icon: 'size-11 rounded-full p-0 shadow-xs backdrop-blur',
  list: 'h-11 w-full gap-2 px-4 text-sm font-semibold',
}

export function FavoriteClinicButton({
  clinicId,
  initialFavoriteId = null,
  isPatient,
  loginHref,
  variant = 'compact',
  savedLabel = 'Saved',
  unsavedLabel = 'Save',
  pendingLabel = 'Saving...',
  removingLabel = pendingLabel,
  buttonAriaLabel,
  savedAriaLabel,
  unsavedAriaLabel,
  pendingAriaLabel,
  removingAriaLabel = pendingAriaLabel,
  reauthenticateLabel,
  lang,
  feedback,
  showIcon = true,
  className,
  favoriteApi,
  onFavoriteChange,
}: FavoriteClinicButtonProps) {
  const { isFavorite, isPending, feedbackState, requiresLogin, handleToggle } = useFavoriteClinic({
    clinicId,
    initialFavoriteId,
    isPatient,
    favoriteApi,
    onFavoriteChange,
  })
  const loginLinkRef = React.useRef<HTMLAnchorElement>(null)
  const errorMessage =
    feedbackState === 'error' ? (feedback?.error ?? 'We could not update your saved clinics. Please try again.') : null
  const label = isPending ? (isFavorite ? removingLabel : pendingLabel) : isFavorite ? savedLabel : unsavedLabel
  const isIconVariant = variant === 'icon'
  const shouldShowIcon = isIconVariant || showIcon
  const content = isIconVariant ? <span className="sr-only">{label}</span> : label
  const accessibleLabel = isPending
    ? ((isFavorite ? removingAriaLabel : pendingAriaLabel) ?? buttonAriaLabel)
    : isFavorite
      ? (savedAriaLabel ?? buttonAriaLabel)
      : (unsavedAriaLabel ?? buttonAriaLabel)
  const buttonVariant = isIconVariant
    ? 'secondary'
    : variant === 'list'
      ? 'secondary'
      : isFavorite
        ? 'primary'
        : 'secondary'

  React.useEffect(() => {
    if (requiresLogin) loginLinkRef.current?.focus()
  }, [requiresLogin])

  if (!isPatient || requiresLogin) {
    const loginLabel = requiresLogin ? reauthenticateLabel : undefined
    return (
      <Button
        asChild
        variant="secondary"
        className={cn(
          VARIANT_CLASSNAMES[variant],
          isIconVariant ? 'bg-card/95 text-primary hover:bg-primary/5' : undefined,
          className,
        )}
      >
        <Link
          href={loginHref}
          lang={lang}
          ref={loginLinkRef}
          aria-label={loginLabel ?? (isFavorite ? savedAriaLabel : unsavedAriaLabel) ?? buttonAriaLabel}
        >
          {shouldShowIcon ? <Heart className="size-4" aria-hidden={true} /> : null}
          {loginLabel && isIconVariant ? <span className="sr-only">{loginLabel}</span> : (loginLabel ?? content)}
        </Link>
      </Button>
    )
  }

  return (
    <div
      lang={lang}
      className={cn('min-w-0 space-y-1', variant === 'compact' ? 'w-full' : undefined, isIconVariant && 'relative')}
    >
      <Button
        type="button"
        variant={buttonVariant}
        aria-pressed={isFavorite}
        aria-label={accessibleLabel}
        disabled={isPending}
        className={cn(
          VARIANT_CLASSNAMES[variant],
          isIconVariant && 'bg-card/95 text-primary hover:bg-primary/5',
          isIconVariant && isFavorite && 'border-primary/40 bg-primary/10 hover:bg-primary/15',
          className,
        )}
        onClick={handleToggle}
      >
        {shouldShowIcon ? (
          <Heart className={cn('size-4', isFavorite ? 'fill-current' : undefined)} aria-hidden={true} />
        ) : null}
        {content}
      </Button>
      <p
        role={variant === 'list' ? undefined : 'status'}
        aria-live="polite"
        className={cn(
          isIconVariant
            ? errorMessage
              ? 'absolute top-full right-0 z-20 mt-1 w-48 rounded-md border border-border bg-card px-2 py-1 text-xs leading-5 text-destructive shadow-sm'
              : 'sr-only'
            : 'min-h-5 text-xs leading-5 text-destructive',
        )}
      >
        {errorMessage}
        {feedbackState && feedbackState !== 'error' ? (
          <span className="sr-only">{feedback?.[feedbackState]}</span>
        ) : null}
      </p>
    </div>
  )
}
