'use client'

import * as React from 'react'
import { Check, ChevronRight, MapPin, Share2, ShieldCheck, Star } from 'lucide-react'
import { Heading } from '@/components/atoms/Heading'
import { Button } from '@/components/atoms/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/atoms/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'
import { Breadcrumb } from '@/components/molecules/Breadcrumb'
import type { ClinicDetailData } from '@/features/clinicDetail/contracts'
import { ClinicProfileGallery } from './ClinicProfileGallery'
import motion from './ClinicProfileMotion.module.css'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'

const heartPath =
  'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z'

export type ClinicProfileProps = {
  data: ClinicDetailData
  favorite: {
    isPatient: boolean
    saved: boolean
    pending?: boolean
    error?: string
    onToggle: () => void
    onSignIn: () => void
  }
  share: { url: string; onCopy: () => Promise<void> }
  map: { allowed: boolean; embedHref?: string }
  onReviewsClick?: (event: React.MouseEvent<HTMLElement>) => void
  onLanguagesClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  onVerificationClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  onMapClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  onAddressClick?: () => void
  locationHeadingRef?: React.Ref<HTMLHeadingElement>
  showLocation?: boolean
  locationInert?: boolean
  navigation?: React.ReactNode
  showDescription?: boolean
  children?: React.ReactNode
  inquiryAside?: React.ReactNode
  afterLocation?: React.ReactNode
}

export function ClinicProfile({
  data,
  favorite,
  share,
  map,
  navigation,
  onReviewsClick,
  onLanguagesClick,
  onVerificationClick,
  onMapClick,
  onAddressClick,
  locationHeadingRef,
  showLocation = true,
  locationInert,
  showDescription = true,
  children,
  inquiryAside,
  afterLocation,
}: ClinicProfileProps) {
  const [shareStatus, setShareStatus] = React.useState<'idle' | 'copied' | 'failed'>('idle')
  const copyRequest = React.useRef(0)
  const copyFeedbackRequest = React.useRef<number | null>(null)
  const [copyFeedback, setCopyFeedback] = React.useState<number | null>(null)
  const favoriteIntent = React.useRef<boolean | null>(null)
  const [favoriteFeedback, setFavoriteFeedback] = React.useState<'saved' | 'removed' | null>(null)
  const favoriteId = React.useId()
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const [mapOpen, setMapOpen] = React.useState(false)
  const locationRef = React.useRef<HTMLElement>(null)
  const detailsTrigger = React.useRef<HTMLButtonElement | null>(null)
  const mapTrigger = React.useRef<HTMLButtonElement | null>(null)
  const mapHeading = React.useRef<HTMLHeadingElement | null>(null)
  const openDetails = (event: React.MouseEvent<HTMLButtonElement>) => {
    detailsTrigger.current = event.currentTarget
    setDetailsOpen(true)
  }
  React.useEffect(() => {
    if (!map.allowed) setMapOpen(false)
  }, [map.allowed])
  React.useEffect(() => {
    if (shareStatus !== 'copied') return
    const timeout = window.setTimeout(() => setShareStatus('idle'), 2000)
    return () => window.clearTimeout(timeout)
  }, [shareStatus])
  React.useLayoutEffect(() => {
    setFavoriteFeedback(favoriteIntent.current === favorite.saved ? (favorite.saved ? 'saved' : 'removed') : null)
    favoriteIntent.current = null
  }, [favorite.saved])
  React.useEffect(() => {
    if (favorite.error) favoriteIntent.current = null
  }, [favorite.error])
  React.useEffect(
    () =>
      cancelClinicMotionOnReduce(() => {
        copyFeedbackRequest.current = null
        favoriteIntent.current = null
        setCopyFeedback(null)
        setFavoriteFeedback(null)
      }),
    [],
  )
  const ReviewEvidence = onReviewsClick ? 'button' : 'span'
  const evidenceCount =
    Number(data.trust.ratingValue !== null && data.trust.reviewCount > 0) +
    Number(data.trust.verification !== 'unverified') +
    Number(data.trust.languages.length > 0)
  const hasEvidence = evidenceCount > 0
  const evidence = hasEvidence ? (
    <div
      className="grid min-h-[70px] items-stretch divide-x divide-white/25 bg-black/70 py-2 text-xs text-white lg:min-h-20 lg:text-sm"
      style={{
        gridTemplateColumns: evidenceCount === 3 ? '1fr 1fr 1.25fr' : `repeat(${evidenceCount}, minmax(0, 1fr))`,
      }}
    >
      {data.trust.ratingValue !== null && data.trust.reviewCount > 0 ? (
        <ReviewEvidence
          type={onReviewsClick ? 'button' : undefined}
          className="flex min-h-11 min-w-0 items-center gap-1 px-1.5 text-left focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset min-[390px]:px-2.5 sm:gap-2 sm:px-3 lg:px-5"
          onClick={onReviewsClick}
        >
          <Star aria-hidden="true" className="size-4 shrink-0 fill-current text-yellow-400 sm:size-5" />
          <span className="min-w-0 flex-1">
            <strong>{data.trust.ratingValue.toFixed(1)} / 5</strong>
            <small className="block leading-tight">{data.trust.reviewCount} reviews</small>
          </span>
          {onReviewsClick ? <ChevronRight aria-hidden="true" className="hidden size-4 shrink-0 lg:block" /> : null}
        </ReviewEvidence>
      ) : null}
      {data.trust.verification !== 'unverified' ? (
        <button
          type="button"
          className="flex min-h-11 min-w-0 items-center gap-1 px-1.5 text-left focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset min-[390px]:px-2.5 sm:gap-2 sm:px-3 lg:px-5"
          onClick={onVerificationClick || openDetails}
        >
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-yellow-400 sm:size-5" />
          <span className="min-w-0 flex-1">
            <strong className="capitalize">{data.trust.verification}</strong>
            <small className="block leading-tight">Verification</small>
          </span>
          <ChevronRight aria-hidden="true" className="hidden size-4 shrink-0 lg:block" />
        </button>
      ) : null}
      {data.trust.languages.length ? (
        <button
          type="button"
          className="flex min-h-11 min-w-0 items-center gap-1 px-1.5 text-left focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset min-[390px]:px-2.5 sm:gap-2 sm:px-3 lg:px-5"
          aria-label={`Clinic languages: ${data.trust.languages.join(', ')}`}
          onClick={onLanguagesClick || openDetails}
        >
          <svg
            aria-hidden="true"
            className="size-[18px] shrink-0 text-yellow-400 sm:size-[22px] lg:size-[26px]"
            viewBox="0.5 3.5 22 17.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 20v-3h3.2a2 2 0 0 0 2-2v-1H12l-2.4-3.2V9a4.5 4.5 0 0 0-9 0v.8c0 2.6 2.4 3.7 2.4 6.2v4" />
            <path d="M15.2 9.5a3.6 3.6 0 0 1 0 5M18.4 7a7.2 7.2 0 0 1 0 10" />
          </svg>
          <span className="min-w-0 flex-1">
            <strong className="[overflow-wrap:anywhere]">
              {data.trust.languages.slice(0, 2).join(', ')}
              {data.trust.languages.length > 2 ? ` +${data.trust.languages.length - 2}` : ''}
            </strong>
            <small className="block leading-tight">Clinic languages</small>
          </span>
          <ChevronRight aria-hidden="true" className="hidden size-4 shrink-0 lg:block" />
        </button>
      ) : null}
    </div>
  ) : null
  const hasLocation = Boolean(data.location.fullAddress || data.location.coordinates)
  return (
    <main className="mx-auto max-w-[1620px] px-6 pt-4 pb-8 text-secondary sm:px-8 sm:pt-6 lg:px-12 xl:px-20 2xl:px-32">
      <Breadcrumb items={data.breadcrumbs} className="mb-5 text-xs [&_*]:text-secondary/75" />
      <div className="mb-5 flex flex-col items-start gap-1 md:flex-row md:items-end md:justify-between md:gap-4">
        <div className="min-w-0">
          <Heading
            as="h1"
            size="h2"
            align="left"
            className="text-[30px] leading-tight [overflow-wrap:anywhere] text-secondary max-[374px]:text-[27px] md:text-[42px]"
          >
            {data.clinicName}
          </Heading>
          {data.location.fullAddress ? (
            <Button
              type="button"
              variant="link"
              className="mt-1 h-auto min-h-11 max-w-full flex-wrap items-center justify-start gap-x-2 gap-y-0 p-0 text-left text-xs whitespace-normal text-secondary/75 sm:mt-2 sm:text-sm"
              onClick={
                onAddressClick ||
                (() => {
                  locationRef.current?.scrollIntoView()
                  locationRef.current?.focus()
                })
              }
            >
              <MapPin aria-hidden="true" className="size-4 shrink-0" />
              {data.location.fullAddress}
              <span className="underline">View location</span>
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-5 self-end">
          <Popover
            onOpenChange={() => {
              copyRequest.current += 1
              setShareStatus('idle')
              setCopyFeedback(null)
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 gap-2 px-1 text-xs underline underline-offset-4 md:px-2 md:text-sm"
              >
                <Share2 aria-hidden="true" className="size-4" />
                Share
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 w-full"
                onClick={() => {
                  const request = ++copyRequest.current
                  copyFeedbackRequest.current = clinicMotionPreference().matches ? null : request
                  void share.onCopy().then(
                    () => {
                      if (request !== copyRequest.current) return
                      setShareStatus('copied')
                      if (copyFeedbackRequest.current === request && !clinicMotionPreference().matches) {
                        setCopyFeedback(request)
                      }
                    },
                    () => {
                      if (request === copyRequest.current) setShareStatus('failed')
                    },
                  )
                }}
              >
                {shareStatus === 'copied' ? (
                  <>
                    <Check aria-hidden="true" key={copyFeedback} className={copyFeedback ? motion.copied : undefined} />{' '}
                    Copied
                  </>
                ) : (
                  'Copy link'
                )}
              </Button>
              {shareStatus === 'failed' ? (
                <label className="mt-3 block text-sm">
                  Copy the clinic link manually
                  <input
                    className="mt-2 w-full rounded border p-2"
                    readOnly
                    value={share.url}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </label>
              ) : null}
              <p role="status" className="mt-2 text-sm">
                {shareStatus === 'copied'
                  ? 'Clinic link copied.'
                  : shareStatus === 'failed'
                    ? 'Automatic copying failed.'
                    : ''}
              </p>
            </PopoverContent>
          </Popover>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 gap-2 px-1 text-xs underline underline-offset-4 md:px-2 md:text-sm"
            aria-pressed={favorite.isPatient ? favorite.saved : undefined}
            disabled={favorite.pending}
            onClick={() => {
              if (favorite.isPatient) {
                favoriteIntent.current = clinicMotionPreference().matches ? null : !favorite.saved
                favorite.onToggle()
              } else favorite.onSignIn()
            }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              data-saved={favorite.saved}
              className={`${motion.favoriteIcon} size-4 ${favorite.saved ? 'text-primary' : ''} ${
                favoriteFeedback === 'saved'
                  ? motion.favoriteSaved
                  : favoriteFeedback === 'removed'
                    ? motion.favoriteRemoved
                    : ''
              }`}
            >
              <defs>
                <clipPath id={`${favoriteId}-heart`}>
                  <path d={heartPath} />
                </clipPath>
                <linearGradient id={`${favoriteId}-glint`}>
                  <stop stopColor="white" stopOpacity="0" />
                  <stop offset=".5" stopColor="white" stopOpacity=".85" />
                  <stop offset="1" stopColor="white" stopOpacity="0" />
                </linearGradient>
              </defs>
              <g clipPath={`url(#${favoriteId}-heart)`}>
                <rect className={motion.favoriteFill} width="24" height="24" />
                <path className={motion.favoriteGlint} d="M5 0h7l-5 24H0Z" fill={`url(#${favoriteId}-glint)`} />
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
            {favorite.pending ? 'Saving…' : favorite.saved ? 'Saved' : 'Save'}
          </Button>
        </div>
      </div>
      <p role="status" className="text-sm text-destructive">
        {favorite.error}
      </p>
      <ClinicProfileGallery clinicName={data.clinicName} images={data.galleryImages} evidence={evidence} />
      {navigation}
      <div
        className={`mt-7 grid gap-10 sm:mt-8 ${inquiryAside ? 'lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_310px] xl:gap-14' : ''}`}
      >
        <div className="min-w-0 space-y-10">
          {showDescription && data.description ? (
            <section>
              <Heading as="h2" size="h4" align="left" className="text-secondary">
                About {data.clinicName}
              </Heading>
              <p className="mt-4 leading-7 text-secondary/75">{data.description}</p>
              <Button type="button" variant="link" className="mt-4 min-h-11 p-0" onClick={openDetails}>
                Get to know the clinic →
              </Button>
            </section>
          ) : null}
          {children}
        </div>
        {inquiryAside ? (
          <aside aria-label="Plan your inquiry" className="hidden lg:block">
            <div className="sticky top-20">{inquiryAside}</div>
          </aside>
        ) : null}
      </div>
      {showLocation && hasLocation ? (
        <section
          ref={locationRef}
          tabIndex={-1}
          inert={locationInert}
          aria-hidden={locationInert || undefined}
          className="mt-11 border-t pt-10 outline-none sm:mt-14 sm:pt-12"
          aria-label="Clinic location"
        >
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">Plan your visit</p>
          <Heading
            as="h2"
            size="h4"
            align="left"
            ref={locationHeadingRef}
            tabIndex={-1}
            className="mt-2 scroll-mt-20 text-[27px] outline-none lg:text-[32px]"
          >
            Location
          </Heading>
          {data.location.fullAddress ? (
            <p className="mt-4 text-secondary/75">{data.location.fullAddress}</p>
          ) : (
            <p className="mt-4 text-secondary/75">
              {data.location.coordinates
                ? 'Address information has not been added to this profile.'
                : 'Location information has not been added to this profile.'}
            </p>
          )}
          {hasLocation && data.location.coordinates ? (
            <div className="relative mt-6 h-72 overflow-hidden rounded-3xl bg-secondary/5 sm:h-96">
              {map.allowed && map.embedHref ? (
                <iframe
                  title={`Map of ${data.clinicName}`}
                  src={map.embedHref}
                  loading="lazy"
                  className="h-full w-full border-0"
                />
              ) : (
                <div className="flex h-full items-center justify-center p-6 text-center text-secondary/75">
                  {map.allowed ? 'Map preview unavailable.' : 'Map is hidden until optional cookies are accepted.'}
                </div>
              )}
              {map.allowed && map.embedHref ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="absolute right-4 bottom-4 min-h-11 rounded-full"
                  ref={mapTrigger}
                  onClick={onMapClick || (() => setMapOpen(true))}
                >
                  View location
                </Button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
      {afterLocation}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            detailsTrigger.current?.focus()
          }}
        >
          <DialogTitle>About {data.clinicName}</DialogTitle>
          <DialogDescription>Information supplied on this clinic profile.</DialogDescription>
          {data.description ? <p>{data.description}</p> : null}
          <div className="space-y-3 text-sm">
            <p>Verification is a findmydoc profile status. Accreditations are listed separately.</p>
            <p>
              Verification:{' '}
              <span className="capitalize">
                {data.trust.verification === 'unverified' ? 'Not verified' : data.trust.verification}
              </span>
            </p>
            {data.trust.accreditations.length ? <p>Accreditations: {data.trust.accreditations.join(', ')}</p> : null}
            {data.trust.languages.length ? <p>Languages: {data.trust.languages.join(', ')}</p> : null}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={mapOpen} onOpenChange={setMapOpen}>
        <DialogContent
          className="flex h-[min(85dvh,800px)] max-w-5xl flex-col"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            mapHeading.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            mapTrigger.current?.focus()
          }}
        >
          <DialogTitle ref={mapHeading} tabIndex={-1}>
            Location of {data.clinicName}
          </DialogTitle>
          <DialogDescription>{data.location.fullAddress || 'Clinic location'}</DialogDescription>
          {map.allowed && map.embedHref ? (
            <iframe
              title={`Interactive map of ${data.clinicName}`}
              src={map.embedHref}
              className="min-h-0 w-full flex-1 border-0"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  )
}
