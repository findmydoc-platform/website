'use client'

import * as React from 'react'
import { Button } from '@/components/atoms/button'
import { UiLink } from '@/components/molecules/Link'
import { useClinicProfileCopy } from './clinicProfileCopy'
import motion from './ClinicProfileMotion.module.css'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'

const heartPath =
  'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z'

export type ClinicProfileFavorite = {
  isPatient: boolean
  saved: boolean
  pending?: boolean
  error?: string
  loginHref?: string
  requiresLoginLabel?: string
  status?: string
  onToggle: () => void
  onSignIn: () => void
}

export function ClinicProfileFavoriteButton({
  favorite,
  placement = 'hero',
}: {
  favorite: ClinicProfileFavorite
  placement?: 'hero' | 'inquiry'
}) {
  const copy = useClinicProfileCopy()
  const intent = React.useRef<boolean | null>(null)
  const [feedback, setFeedback] = React.useState<'saved' | 'removed' | null>(null)
  const id = React.useId()

  React.useLayoutEffect(() => {
    setFeedback(intent.current === favorite.saved ? (favorite.saved ? 'saved' : 'removed') : null)
    intent.current = null
  }, [favorite.saved])
  const clearRejectedIntent = React.useCallback(
    (button: HTMLButtonElement | null) => {
      if (button && favorite.error) intent.current = null
    },
    [favorite.error],
  )

  const observeHeartAnimation = React.useCallback((icon: SVGSVGElement | null) => {
    if (!icon) return
    return cancelClinicMotionOnReduce(() => {
      intent.current = null
      setFeedback(null)
    })
  }, [])

  const focusLoginLink = React.useCallback(
    (link: HTMLAnchorElement | null) => {
      if (placement === 'hero' && favorite.requiresLoginLabel) link?.focus()
    },
    [favorite.requiresLoginLabel, placement],
  )

  const isInquiryAction = placement === 'inquiry'
  const actionCopy = isInquiryAction ? copy.favorite : copy.favoriteControls
  const label = favorite.requiresLoginLabel ?? (favorite.saved ? actionCopy.saved : actionCopy.save)
  const content = (
    <>
      <svg
        ref={observeHeartAnimation}
        aria-hidden="true"
        viewBox="0 0 24 24"
        data-saved={favorite.saved}
        className={`${motion.favoriteIcon} size-4 ${favorite.saved ? 'text-primary' : ''} ${
          feedback === 'saved' ? motion.favoriteSaved : feedback === 'removed' ? motion.favoriteRemoved : ''
        }`}
      >
        <defs>
          <clipPath id={`${id}-heart`}>
            <path d={heartPath} />
          </clipPath>
          <linearGradient id={`${id}-glint`}>
            <stop stopColor="white" stopOpacity="0" />
            <stop offset=".5" stopColor="white" stopOpacity=".85" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g clipPath={`url(#${id}-heart)`}>
          <rect className={motion.favoriteFill} width="24" height="24" />
          <path className={motion.favoriteGlint} d="M5 0h7l-5 24H0Z" fill={`url(#${id}-glint)`} />
        </g>
        <path
          d={heartPath}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {favorite.pending ? (favorite.saved ? copy.favoriteControls.removing : copy.favoriteControls.saving) : label}
    </>
  )

  const className = isInquiryAction
    ? `${motion.quietText} min-h-12 w-full gap-2 text-[11px] font-normal hover:bg-transparent`
    : 'min-h-11 gap-2 px-1 text-xs font-normal text-foreground underline underline-offset-3 hover:bg-transparent hover:text-foreground md:text-[13px]'

  if (favorite.loginHref) {
    return (
      <UiLink href={favorite.loginHref} appearance="ghost" className={className} ref={focusLoginLink}>
        {content}
      </UiLink>
    )
  }

  return (
    <Button
      ref={clearRejectedIntent}
      type="button"
      variant="ghost"
      className={className}
      aria-pressed={favorite.isPatient ? favorite.saved : undefined}
      disabled={favorite.pending}
      onClick={() => {
        if (favorite.isPatient) {
          intent.current = clinicMotionPreference().matches ? null : !favorite.saved
          favorite.onToggle()
        } else favorite.onSignIn()
      }}
    >
      {content}
    </Button>
  )
}
