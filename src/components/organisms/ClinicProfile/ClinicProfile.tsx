'use client'

import { useClinicProfileCopy } from './clinicProfileCopy'
import * as React from 'react'
import { Check, ChevronRight, MapPin, Share2, ShieldCheck, Star } from 'lucide-react'
import { Heading } from '@/components/atoms/Heading'
import { Button } from '@/components/atoms/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/atoms/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/atoms/popover'
import { Breadcrumb } from '@/components/molecules/Breadcrumb'
import type { ClinicLocationMapPlacementProps } from '@/components/molecules/ClinicLocationMap'
import type { ClinicDetailData } from '@/features/clinicDetail/contracts'
import { ClinicProfileGallery } from './ClinicProfileGallery'
import { ClinicProfileFavoriteButton, type ClinicProfileFavorite } from './ClinicProfileFavoriteButton'
import motion from './ClinicProfileMotion.module.css'
import { verificationTone } from './clinicProfileDisplay'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'
import { expireCopiedFeedback } from './share-feedback'

const evidenceItemClass =
  'relative flex min-h-11 min-w-0 items-center gap-1.5 px-2 text-left focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset max-[374px]:gap-1 max-[374px]:px-1.5 md:gap-2 md:px-2.5 min-[1200px]:gap-3 min-[1200px]:px-4'
const evidenceActionClass = `${evidenceItemClass} cursor-pointer rounded-none text-xs leading-tight font-normal whitespace-normal text-white ring-offset-0 transition-colors duration-150 hover:bg-white/[.043] hover:text-white motion-reduce:transition-none`
const evidenceChevronClass = 'hidden size-[15px] shrink-0 min-[1200px]:block'

export type ClinicProfileProps = {
  data: ClinicDetailData
  favorite: ClinicProfileFavorite
  share: {
    url: string
    onCopy: () => Promise<void>
    native?: { isAvailable: () => boolean; onShare: () => Promise<void> }
  }
  map:
    | { allowed: false; Component?: React.ComponentType<ClinicLocationMapPlacementProps> }
    | { allowed: true; Component: React.ComponentType<ClinicLocationMapPlacementProps> }
  locationActions?: React.ReactNode
  onReviewsClick?: (event: React.MouseEvent<HTMLElement>) => void
  onLanguagesClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  onVerificationClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  onMapClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  onAddressClick?: () => void
  locationHeadingRef?: React.Ref<HTMLHeadingElement>
  showLocation?: boolean
  locationInert?: boolean
  navigation?: React.ReactNode
  profileNotice?: React.ReactNode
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
  locationActions,
  navigation,
  profileNotice,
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
  const copy = useClinicProfileCopy()
  const locationCity = data.location.city?.trim()
  const LocationMap = map.allowed ? map.Component : null
  const [shareStatus, setShareStatus] = React.useState<'idle' | 'copied' | 'failed' | 'native-failed'>('idle')
  const [showNativeShare, setShowNativeShare] = React.useState(false)
  const nativeShare = share.native
  const showManualLink = shareStatus === 'failed' || shareStatus === 'native-failed'
  const shareRequest = React.useRef(0)
  const copyFeedbackRequest = React.useRef<number | null>(null)
  const [copyFeedback, setCopyFeedback] = React.useState<number | null>(null)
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
  if (!map.allowed && mapOpen) setMapOpen(false)

  const displayCopyStatus = React.useCallback(
    (status: HTMLParagraphElement | null) => {
      if (!status || shareStatus !== 'copied') return
      return expireCopiedFeedback(() => setShareStatus('idle'))
    },
    [shareStatus],
  )

  const observeShareMotion = React.useCallback((popover: HTMLDivElement | null) => {
    if (!popover) return
    const unsubscribe = cancelClinicMotionOnReduce(() => {
      copyFeedbackRequest.current = null
      setCopyFeedback(null)
    })
    return () => {
      unsubscribe()
      shareRequest.current += 1
    }
  }, [])
  const ReviewEvidence = onReviewsClick ? Button : 'span'
  const evidenceCount =
    Number(data.trust.ratingValue !== null && data.trust.reviewCount > 0) +
    Number(data.trust.verification !== 'unverified') +
    Number(data.trust.languages.length > 0)
  const hasEvidence = evidenceCount > 0
  const evidence = hasEvidence ? (
    <div
      className="grid min-h-[70px] items-stretch bg-[#10161c]/60 px-0.5 py-2 text-xs leading-tight text-white backdrop-blur-[3px] md:min-h-[78px] md:px-1 md:py-3 [&>:not(:last-child)]:after:pointer-events-none [&>:not(:last-child)]:after:absolute [&>:not(:last-child)]:after:top-1/2 [&>:not(:last-child)]:after:right-0 [&>:not(:last-child)]:after:h-6 [&>:not(:last-child)]:after:w-px [&>:not(:last-child)]:after:-translate-y-1/2 [&>:not(:last-child)]:after:bg-white/15 md:[&>:not(:last-child)]:after:h-8"
      style={{
        gridTemplateColumns: evidenceCount === 3 ? '.9fr 1fr 1.2fr' : `repeat(${evidenceCount}, minmax(0, 1fr))`,
      }}
    >
      {data.trust.ratingValue !== null && data.trust.reviewCount > 0 ? (
        <ReviewEvidence
          {...(onReviewsClick ? ({ type: 'button', variant: 'ghost', size: 'clear' } as const) : {})}
          className={onReviewsClick ? evidenceActionClass : evidenceItemClass}
          onClick={onReviewsClick}
        >
          <Star aria-hidden="true" className="size-4 shrink-0 fill-current text-yellow-400 md:size-[22px]" />
          <span className="min-w-0 flex-1">
            <strong className="text-[13px] md:text-[15px] lg:text-[17px]">
              {copy.review.formatRating(data.trust.ratingValue)} <span className="text-[11px] font-normal">/ 5</span>
            </strong>
            <small className="mt-0.5 block text-[9px] leading-tight md:mt-1 md:text-[11px]">
              {copy.trust.reviewCount(data.trust.reviewCount)}
            </small>
          </span>
          {onReviewsClick ? (
            <ChevronRight aria-hidden="true" strokeWidth={1.7} className={evidenceChevronClass} />
          ) : null}
        </ReviewEvidence>
      ) : null}
      {data.trust.verification !== 'unverified' ? (
        <Button
          type="button"
          variant="ghost"
          size="clear"
          className={evidenceActionClass}
          onClick={onVerificationClick || openDetails}
        >
          <span
            className={`grid h-5 w-[18px] shrink-0 place-items-center rounded-[5px] md:h-[26px] md:w-6 md:rounded-md ${verificationTone[data.trust.verification]}`}
          >
            <ShieldCheck aria-hidden="true" className="size-3.5 md:size-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="text-[13px] capitalize md:text-[15px] lg:text-[17px]">
              {copy.trust[data.trust.verification]}
            </strong>
            <small className="mt-0.5 block text-[9px] leading-tight md:mt-1 md:text-[11px]">
              {copy.trust.verification}
            </small>
          </span>
          <ChevronRight aria-hidden="true" strokeWidth={1.7} className={evidenceChevronClass} />
        </Button>
      ) : null}
      {data.trust.languages.length ? (
        <Button
          type="button"
          variant="ghost"
          size="clear"
          className={evidenceActionClass}
          aria-description={data.trust.languages.length > 2 ? data.trust.languages.join(', ') : undefined}
          onClick={onLanguagesClick || openDetails}
        >
          <svg
            aria-hidden="true"
            className="size-[19px] shrink-0 text-yellow-400 md:size-[22px] lg:size-[26px]"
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
            <strong className="font-semibold [overflow-wrap:anywhere] md:text-[13px] lg:text-sm">
              {data.trust.languages.slice(0, 2).join(', ')}
              {data.trust.languages.length > 2 ? ` +${copy.number(data.trust.languages.length - 2)}` : ''}
            </strong>
            <small className="mt-0.5 block text-[9px] leading-tight md:mt-1 md:text-[11px]">
              {copy.trust.clinicLanguages}
            </small>
          </span>
          <ChevronRight aria-hidden="true" strokeWidth={1.7} className={evidenceChevronClass} />
        </Button>
      ) : null}
    </div>
  ) : null
  const hasLocation = Boolean(data.location.fullAddress || data.location.coordinates || data.arrival?.length)
  return (
    <main className="mx-auto max-w-[1620px] px-6 pt-4 pb-8 text-secondary [--destructive:#b91c1c] sm:px-8 sm:pt-6 lg:px-12 xl:px-20 2xl:px-32">
      <Breadcrumb
        items={data.breadcrumbs}
        label={copy.navigation.breadcrumb}
        className={`${motion.quietText} ${motion.breadcrumb} mb-5 text-xs lg:mb-4`}
      />
      <div className="mb-7 flex flex-col items-start gap-1 min-[600px]:mb-[11px] md:mb-[7px] md:flex-row md:items-end md:justify-between md:gap-4 lg:mb-4">
        <div className="min-w-0">
          <Heading
            as="h1"
            size="h2"
            align="left"
            className="text-[30px] leading-[1.2] tracking-[-0.035em] [overflow-wrap:anywhere] text-secondary max-[374px]:text-[27px] md:text-[42px] lg:text-[42px]"
          >
            {data.clinicName}
          </Heading>
          {data.location.fullAddress ? (
            <Button
              type="button"
              variant="link"
              className={`${motion.quietText} mt-1 h-auto min-h-11 max-w-full flex-wrap items-center justify-start gap-x-2 gap-y-0 p-0 text-left text-xs font-normal whitespace-normal hover:no-underline sm:mt-2 sm:text-sm lg:mt-0 lg:text-[13px]`}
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
              <span className="underline">{copy.location.viewLocation}</span>
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-5 self-end">
          <Popover
            onOpenChange={(open) => {
              shareRequest.current += 1
              setShareStatus('idle')
              setCopyFeedback(null)
              setShowNativeShare(open && (nativeShare?.isAvailable() ?? false))
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 gap-2 px-1 text-xs font-normal text-foreground underline underline-offset-3 hover:bg-transparent hover:text-foreground md:text-[13px]"
              >
                <Share2 aria-hidden="true" className="size-4" />
                <span>{copy.share.action}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent ref={observeShareMotion} aria-label={copy.share.title} align="end" className="w-72">
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 w-full"
                onClick={() => {
                  const request = ++shareRequest.current
                  copyFeedbackRequest.current = clinicMotionPreference().matches ? null : request
                  void share.onCopy().then(
                    () => {
                      if (request !== shareRequest.current) return
                      setShareStatus('copied')
                      if (copyFeedbackRequest.current === request && !clinicMotionPreference().matches) {
                        setCopyFeedback(request)
                      }
                    },
                    () => {
                      if (request === shareRequest.current) setShareStatus('failed')
                    },
                  )
                }}
              >
                {shareStatus === 'copied' ? (
                  <>
                    <Check aria-hidden="true" key={copyFeedback} className={copyFeedback ? motion.copied : undefined} />{' '}
                    {copy.share.copied}
                  </>
                ) : (
                  copy.share.copy
                )}
              </Button>
              {showNativeShare && nativeShare ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-2 min-h-11 w-full"
                  onClick={() => {
                    const request = ++shareRequest.current
                    setShareStatus('idle')
                    void nativeShare.onShare().catch(() => {
                      if (request === shareRequest.current) setShareStatus('native-failed')
                    })
                  }}
                >
                  {copy.share.action}
                </Button>
              ) : null}
              {showManualLink ? (
                <label className="mt-3 block text-sm">
                  {copy.share.manual}
                  <input
                    className="mt-2 w-full rounded border p-2"
                    readOnly
                    value={share.url}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </label>
              ) : null}
              <p
                ref={displayCopyStatus}
                role="status"
                className={shareStatus === 'failed' ? 'mt-2 text-sm' : 'sr-only'}
              >
                {shareStatus === 'copied' ? copy.share.success : shareStatus === 'failed' ? copy.share.failure : null}
                {shareStatus === 'native-failed' ? copy.share.manual : null}
              </p>
            </PopoverContent>
          </Popover>
          <ClinicProfileFavoriteButton favorite={favorite} />
        </div>
      </div>
      <p role="status" className="text-sm text-destructive">
        {favorite.error}
        <span className="sr-only">{favorite.status}</span>
      </p>
      <ClinicProfileGallery clinicName={data.clinicName} images={data.galleryImages} evidence={evidence} />
      {profileNotice}
      {navigation}
      <div
        className={`mt-7 grid gap-10 sm:mt-8 ${inquiryAside ? 'lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_310px] xl:gap-14' : ''}`}
      >
        <div className="min-w-0 space-y-10">
          {showDescription && data.description ? (
            <section>
              <Heading as="h2" size="h4" align="left" className="text-secondary">
                {copy.overview.aboutFor(data.clinicName)}
              </Heading>
              <p className="mt-4 leading-7 text-secondary/75">{data.description}</p>
              <Button type="button" variant="link" className="mt-4 min-h-11 p-0" onClick={openDetails}>
                {copy.overview.explore + ' →'}
              </Button>
            </section>
          ) : null}
          {children}
        </div>
        {inquiryAside ? (
          <aside
            aria-label={copy.inquiry.plan}
            className="hidden lg:-mt-[29px] lg:block [@media(max-height:760px)]:lg:mt-0"
          >
            <div className="sticky top-[90px] pt-10 [@media(max-height:760px)]:top-20 [@media(max-height:760px)]:pt-0">
              {inquiryAside}
            </div>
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
          aria-label={copy.location.heading}
        >
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">
            {copy.overview.locationSummary}
          </p>
          <Heading
            as="h2"
            size="h4"
            align="left"
            ref={locationHeadingRef}
            tabIndex={-1}
            className="mt-2 scroll-mt-20 text-[27px] [overflow-wrap:anywhere] text-secondary outline-none lg:text-[32px]"
          >
            {locationCity ? copy.location.inCity(locationCity) : copy.location.panelTitle}
          </Heading>
          {data.location.fullAddress ? (
            <p className={`${motion.quietText} mt-3 text-xs min-[600px]:text-sm`}>{data.location.fullAddress}</p>
          ) : (
            <p className="mt-4 text-secondary/75">{copy.location.addressNotProvided}</p>
          )}
          {data.location.coordinates ? (
            LocationMap ? (
              <LocationMap
                coordinates={data.location.coordinates}
                clinicName={data.clinicName}
                className="mt-6 h-[330px] rounded-[18px] min-[600px]:h-[340px] min-[600px]:rounded-3xl"
                expandRef={mapTrigger}
                onExpand={onMapClick || (() => setMapOpen(true))}
              />
            ) : (
              <div className="mt-6 grid h-[330px] place-items-center rounded-[18px] bg-secondary/5 p-6 text-center text-secondary/75 min-[600px]:h-[340px] min-[600px]:rounded-3xl">
                {copy.location.consentPlaceholder}
              </div>
            )
          ) : null}
          {onMapClick &&
          (data.location.coordinates
            ? !LocationMap && data.arrival?.length
            : data.arrival?.length || (map.allowed && data.location.fullAddress && locationActions)) ? (
            <Button
              type="button"
              variant="outline"
              aria-haspopup="dialog"
              className="mt-4 min-h-11"
              onClick={onMapClick}
            >
              {copy.location.viewLocation}
            </Button>
          ) : null}
        </section>
      ) : null}
      {afterLocation}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent
          closeLabel={copy.location.closeDialog}
          aria-modal="true"
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            detailsTrigger.current?.focus()
          }}
        >
          <DialogTitle>{copy.overview.aboutFor(data.clinicName)}</DialogTitle>
          <DialogDescription>{copy.overview.profileInformation}</DialogDescription>
          {data.description ? <p>{data.description}</p> : null}
          <div className="space-y-3 text-sm">
            <p>{copy.overview.verificationSummary}</p>
            <p>
              {copy.trust.verification}:{' '}
              <span className="capitalize">
                {data.trust.verification === 'unverified'
                  ? copy.trust.notVerified
                  : copy.trust[data.trust.verification]}
              </span>
            </p>
            {data.trust.accreditations.length ? (
              <p>
                {copy.trust.accreditations}: {data.trust.accreditations.join(', ')}
              </p>
            ) : null}
            {data.trust.languages.length ? (
              <p>
                {copy.overview.shortLanguages}: {data.trust.languages.join(', ')}
              </p>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={mapOpen} onOpenChange={setMapOpen}>
        <DialogContent
          closeLabel={copy.location.closeDialog}
          aria-modal="true"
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
            {copy.location.titleFor(data.clinicName)}
          </DialogTitle>
          <DialogDescription>{data.location.fullAddress || copy.location.heading}</DialogDescription>
          {LocationMap && data.location.coordinates ? (
            <LocationMap
              coordinates={data.location.coordinates}
              clinicName={data.clinicName}
              className="min-h-0 flex-1"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  )
}
