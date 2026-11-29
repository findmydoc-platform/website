'use client'

import * as React from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { Heading } from '@/components/atoms/Heading'
import { RatingStars } from '@/components/molecules/RatingSummary'
import { Button } from '@/components/atoms/button'
import {
  ClinicProfileInquiry,
  type ClinicProfileInquiryProps,
} from '@/components/organisms/ClinicProfile/ClinicProfileInquiry'
import { ClinicProfileReviews, ReviewEntry } from '@/components/organisms/ClinicProfileReviews/ClinicProfileReviews'
import { ClinicProfileSectionHeading } from '@/components/organisms/ClinicProfile/ClinicProfileSectionHeading'
import { getClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { getClinicReviewsCopy } from '@/features/clinicDetail/reviewsCopy'
import type { ClinicDetailData } from '@/features/clinicDetail/contracts'
import { ClinicProfileExperience } from '@/components/organisms/ClinicProfile/ClinicProfileExperience'
import type { ClinicProfileProps } from '@/components/organisms/ClinicProfile/ClinicProfile'
import { useClinicProfileLocale } from '@/components/organisms/ClinicProfile/clinicProfileLocale'
import { ClinicProfileFavoriteButton } from '@/components/organisms/ClinicProfile/ClinicProfileFavoriteButton'
import motion from '@/components/organisms/ClinicProfile/ClinicProfileMotion.module.css'
import { formatTreatmentPrice, visibleSpecialty } from '@/components/organisms/ClinicProfile/clinicProfileDisplay'
import {
  cancelClinicMotionOnReduce,
  clinicMotionPreference,
} from '@/components/organisms/ClinicProfile/clinicProfileMotion'

export type ClinicProfileCompleteProps = {
  data: ClinicDetailData
  inquiry: Omit<
    ClinicProfileInquiryProps,
    | 'clinicName'
    | 'sectionId'
    | 'sectionRef'
    | 'headingRef'
    | 'doctors'
    | 'treatments'
    | 'feedbackRef'
    | 'onShowPrivacy'
  >
  favorite: ClinicProfileProps['favorite']
  share: ClinicProfileProps['share']
  map: ClinicProfileProps['map']
  locationActions?: ClinicProfileProps['locationActions']
  locationCity?: ClinicProfileProps['locationCity']
  privacyPolicyHref?: string
  inquiryNotice?: React.ReactNode
  profileNotice?: React.ReactNode
  reviewSubmission?: React.ReactNode
}

export function ClinicProfileComplete({
  data,
  inquiry,
  favorite,
  share,
  map,
  locationCity,
  locationActions,
  privacyPolicyHref,
  inquiryNotice,
  profileNotice,
  reviewSubmission,
}: ClinicProfileCompleteProps) {
  const locale = useClinicProfileLocale()
  const t = getClinicProfileTranslator(locale)
  const { formatRating } = getClinicReviewsCopy(locale)
  const [showMobileAction, setShowMobileAction] = React.useState(true)
  const experience = React.useRef<HTMLDivElement>(null)
  const inquirySection = React.useRef<HTMLElement>(null)
  const inquiryFeedback = React.useRef<HTMLDivElement>(null)
  const inquiryHeading = React.useRef<HTMLHeadingElement>(null)
  const inquiryRail = React.useRef<HTMLElement>(null)
  const focusFrame = React.useRef(0)
  React.useEffect(() => () => cancelAnimationFrame(focusFrame.current), [])

  const keepFocusAboveInquiryRail = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target
    if (!event.currentTarget.contains(target)) return
    cancelAnimationFrame(focusFrame.current)
    // The browser can scroll the focused control after dispatching its focus event.
    focusFrame.current = requestAnimationFrame(() => {
      const rail = inquiryRail.current
      if (!rail || rail.inert || rail.contains(target) || target !== document.activeElement) return

      const { top, height } = rail.getBoundingClientRect()
      const focused = target.getBoundingClientRect()
      if (height && focused.bottom > top && focused.top < top + height) {
        window.scrollBy({ top: focused.bottom - top + 8, behavior: 'instant' })
      }
    })
  }

  const jumpToInquiry = () => {
    const target = inquiryHeading.current
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  const available = data.doctors.length > 0 || data.treatments.length > 0

  React.useEffect(() => {
    const target = inquirySection.current
    if (!available || !target) return
    let frame = 0
    const measure = () => {
      const formTop = target.getBoundingClientRect().top
      const bottom = window.visualViewport
        ? window.visualViewport.height + window.visualViewport.offsetTop
        : window.innerHeight
      setShowMobileAction((visible) => formTop >= bottom + (visible ? -2 : 12))
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(target.closest('main') || target)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('resize', schedule)
    measure()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('resize', schedule)
    }
  }, [available])
  const selectedDoctor = data.doctors.find((doctor) => doctor.id === inquiry.selectedDoctorId)
  const selectedTreatment = data.treatments.find((treatment) => treatment.id === inquiry.selectedTreatmentId)
  const selectionName = selectedTreatment?.name || selectedDoctor?.name
  const selectedPrice =
    selectedTreatment?.priceFrom != null ? formatTreatmentPrice(selectedTreatment.priceFrom, locale) : undefined
  const mobileActionVisible = showMobileAction && !inquiry.isSubmitted
  const lastSelection = React.useRef({ treatment: selectedTreatment?.id, doctor: selectedDoctor?.id })

  React.useEffect(() => {
    const selection = { treatment: selectedTreatment?.id, doctor: selectedDoctor?.id }
    const kind =
      selection.treatment && selection.treatment !== lastSelection.current.treatment
        ? 'treatment'
        : selection.doctor && selection.doctor !== lastSelection.current.doctor
          ? 'doctor'
          : null
    lastSelection.current = selection
    const preference = clinicMotionPreference()
    if (!kind || preference.matches) return
    let animation: Animation | undefined
    const frame = requestAnimationFrame(() => {
      if (preference.matches) return
      const checks = experience.current?.querySelectorAll<HTMLElement>(`[data-clinic-choice="${kind}"]`)
      const visible = Array.from(checks || []).find((check) => {
        const { top, right, bottom, left, width } = check.getBoundingClientRect()
        return (
          width &&
          top >= 60 &&
          bottom <= window.innerHeight &&
          check.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
        )
      })
      animation = visible?.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1)' }], {
        duration: 160,
        easing: 'cubic-bezier(.2,.7,.2,1)',
      })
    })
    const cancel = () => {
      cancelAnimationFrame(frame)
      animation?.cancel()
    }
    const unsubscribe = cancelClinicMotionOnReduce(cancel, preference)
    return () => {
      unsubscribe()
      cancel()
    }
  }, [selectedTreatment?.id, selectedDoctor?.id])

  return (
    <div ref={experience} className="contents" onFocusCapture={keepFocusAboveInquiryRail}>
      <ClinicProfileExperience
        data={data}
        favorite={favorite}
        share={share}
        map={map}
        locationCity={locationCity}
        locationActions={locationActions}
        privacyPolicyHref={privacyPolicyHref}
        profileNotice={profileNotice}
        selectedDoctorId={inquiry.selectedDoctorId || null}
        selectedTreatmentId={inquiry.selectedTreatmentId || null}
        onDoctorChange={(id) => inquiry.onDoctorChange(id || '')}
        onTreatmentChange={(id) => inquiry.onTreatmentChange(id || '')}
        onInquiry={jumpToInquiry}
        reviews={({ openDetail }) => (
          <div className="space-y-8">
            <ClinicProfileReviews
              ratingValue={data.trust.ratingValue}
              reviews={data.reviews}
              navigation={{ doctors: data.doctors, treatments: data.treatments, openDetail }}
            />
            {reviewSubmission}
          </div>
        )}
        overviewReviews={({ showReviews, openDetail }) =>
          data.reviews.items.length ? (
            <section className="border-t border-border pt-8">
              <ClinicProfileSectionHeading label="In their own words">Patient experiences</ClinicProfileSectionHeading>
              <div className="mt-5 flex items-center gap-5">
                {data.trust.ratingValue != null ? (
                  <strong className="shrink-0 text-[42px] leading-none tracking-tight whitespace-nowrap text-secondary sm:text-[44px]">
                    {formatRating(data.trust.ratingValue)}{' '}
                    <span className="text-sm font-normal text-secondary/75">/ 5</span>
                  </strong>
                ) : null}
                <div className="flex flex-col items-start gap-1">
                  {data.trust.ratingValue != null ? <RatingStars value={data.trust.ratingValue} /> : null}
                  <Button
                    type="button"
                    variant="link"
                    onClick={showReviews}
                    className="h-auto min-h-11 p-0 text-xs font-normal text-primary-hover underline"
                  >
                    {t('trust.reviewCount', { count: data.reviews.totalCount })}
                  </Button>
                </div>
              </div>
              <div className="mt-4 grid gap-y-5 sm:grid-cols-2 sm:gap-x-6 sm:[&>*+*]:border-l sm:[&>*+*]:border-border">
                {data.reviews.items.slice(0, 2).map((review) => (
                  <ReviewEntry
                    key={review.id}
                    review={review}
                    preview
                    navigation={{ doctors: data.doctors, treatments: data.treatments, openDetail }}
                  />
                ))}
              </div>
              <Button
                shape="pill"
                type="button"
                variant="secondary"
                size="lg"
                className="mt-2 gap-3 motion-reduce:transition-none"
                onClick={showReviews}
              >
                Read reviews <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
              </Button>
            </section>
          ) : null
        }
        inquiryAside={
          available
            ? ({ showDoctors, showTreatments }) => (
                <>
                  <div className="flex max-h-[calc(100dvh-12rem)] flex-col rounded-3xl border border-primary/15 bg-card px-6 py-6 shadow-[0_8px_24px_rgb(0_78_165/0.08)] [@media(max-height:760px)]:max-h-[calc(100dvh-8.75rem)] [@media(max-height:760px)]:p-4">
                    <div className="min-h-0 [scrollbar-width:thin] overflow-y-auto overscroll-contain [@media(max-height:760px)]:scroll-pb-2 [@media(max-height:760px)]:[mask-image:linear-gradient(black_calc(100%-0.5rem),transparent)] [@media(max-height:760px)]:pb-2">
                      {selectionName ? (
                        <Heading
                          as="h2"
                          size="h6"
                          align="left"
                          className="text-lg leading-tight font-medium text-foreground/80 lg:text-lg"
                        >
                          Your inquiry
                        </Heading>
                      ) : (
                        <>
                          <p className="text-[10px] font-semibold tracking-widest text-foreground/80 uppercase">
                            Your next step
                          </p>
                          <Heading
                            as="h2"
                            size="h4"
                            align="left"
                            className="mt-3 leading-tight text-secondary lg:text-[28px]"
                          >
                            Let's talk about
                            <br />
                            your care.
                          </Heading>
                          <p lang="en" className="mt-3 text-[13px] leading-[1.8] text-foreground/80">
                            Ask the clinic about your options, costs or planning your visit.
                          </p>
                        </>
                      )}
                      <div className={selectionName ? 'mt-3 space-y-2' : 'mt-5 space-y-1 border-t border-border pt-4'}>
                        {!selectionName ? (
                          <>
                            <p className="text-[10px] font-bold tracking-widest text-foreground/80 uppercase">
                              Your selection
                            </p>
                            {data.treatments.length ? (
                              <p className="mt-1 text-xs text-foreground/80">No treatment selected yet</p>
                            ) : null}
                          </>
                        ) : null}
                        {data.treatments.length ? (
                          <InquiryChoice
                            type="treatment"
                            selected={selectedTreatment?.name}
                            detail={selectedPrice}
                            onBrowse={showTreatments}
                            onRemove={() => inquiry.onTreatmentChange('')}
                          />
                        ) : null}
                        {data.doctors.length ? (
                          <InquiryChoice
                            type="doctor"
                            selected={selectedDoctor?.name}
                            detail={selectedDoctor && visibleSpecialty(selectedDoctor.specialty)}
                            onBrowse={showDoctors}
                            onRemove={() => inquiry.onDoctorChange('')}
                          />
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-3 shrink-0 border-t border-border pt-4 [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:pt-2">
                      <Button
                        shape="pill"
                        type="button"
                        className={`${motion.primaryAction} min-h-11 w-full gap-3 text-[13px] font-bold motion-reduce:transition-none`}
                        onClick={jumpToInquiry}
                      >
                        Make an inquiry <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px]" />
                      </Button>
                      <p
                        lang="en"
                        className="mt-3 text-center text-[11px] text-foreground/80 [@media(max-height:760px)]:mt-2"
                      >
                        No commitment. Not a booking.
                      </p>
                    </div>
                  </div>
                  <div className="mt-2">
                    <ClinicProfileFavoriteButton favorite={favorite} placement="inquiry" />
                    {favorite.error ? <p className="text-center text-xs text-destructive">{favorite.error}</p> : null}
                  </div>
                </>
              )
            : undefined
        }
        afterLocation={
          available ? (
            ({ showPrivacy }) => (
              <div className="mt-11 border-t pt-10 pb-12 sm:mt-14 sm:pt-12">
                {inquiryNotice}
                <ClinicProfileInquiry
                  {...inquiry}
                  clinicName={data.clinicName}
                  sectionId="clinic-inquiry"
                  sectionRef={inquirySection}
                  headingRef={inquiryHeading}
                  doctors={data.doctors}
                  treatments={data.treatments}
                  feedbackRef={inquiryFeedback}
                  onShowPrivacy={showPrivacy}
                />
              </div>
            )
          ) : (
            <section lang="en" className="mt-16 border-t pt-12">
              <Heading
                as="h2"
                size="h4"
                align="left"
                className="text-2xl font-semibold tracking-normal text-secondary lg:text-2xl"
              >
                Online inquiries
              </Heading>
              <p className="mt-3 text-secondary/75">
                Online inquiries through findmydoc are currently unavailable for this clinic.
              </p>
            </section>
          )
        }
      />
      {available ? (
        <section
          ref={inquiryRail}
          data-clinic-inquiry-rail
          aria-label="Inquiry summary"
          inert={!mobileActionVisible}
          aria-hidden={!mobileActionVisible}
          className={`${motion.inquiryRail} fixed inset-x-0 bottom-0 z-30 flex min-h-[69px] items-center justify-between gap-3 border-t bg-background px-6 pt-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-lg min-[600px]:gap-[18px] min-[600px]:px-8 lg:hidden`}
        >
          <div className="min-w-0 space-y-1 text-[11px] leading-tight font-semibold min-[600px]:text-xs">
            {selectedTreatment ? (
              <div className="flex items-start gap-1.5">
                <Check aria-hidden="true" data-clinic-choice="treatment" className="size-3 shrink-0 text-primary" />
                <span className="min-w-0 truncate" title={selectedTreatment.name}>
                  {selectedTreatment.name}
                </span>
              </div>
            ) : null}
            {selectedDoctor ? (
              <div className="flex items-start gap-1.5">
                <Check aria-hidden="true" data-clinic-choice="doctor" className="size-3 shrink-0 text-primary" />
                <span className="min-w-0 truncate" title={selectedDoctor.name}>
                  {selectedDoctor.name}
                </span>
              </div>
            ) : null}
            {selectedPrice ? (
              <p className="pl-[1.125rem] text-xs font-normal text-secondary/75">{selectedPrice}</p>
            ) : null}
            {selectionName ? null : (
              <div className="space-y-0.5">
                <span className="block text-secondary">Your next step</span>
                <span lang="en" className="block text-[11px] leading-snug font-normal text-foreground/80">
                  Questions about your care?
                </span>
              </div>
            )}
          </div>
          <Button
            shape="pill"
            type="button"
            className={`${motion.primaryAction} min-h-11 min-w-[126px] shrink-0 gap-2 px-3 text-[11px] font-bold motion-reduce:transition-none min-[375px]:min-w-[137px] min-[600px]:min-h-[46px] min-[600px]:min-w-[167px] min-[600px]:text-xs`}
            onClick={jumpToInquiry}
          >
            Make an inquiry <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-3.5 min-[600px]:size-4" />
          </Button>
        </section>
      ) : null}
    </div>
  )
}

function InquiryChoice({
  type,
  selected,
  detail,
  onBrowse,
  onRemove,
}: {
  type: 'treatment' | 'doctor'
  selected?: string
  detail?: string
  onBrowse: (event: React.MouseEvent<HTMLElement>) => void
  onRemove: () => void
}) {
  const browse = React.useRef<HTMLButtonElement>(null)

  return (
    <div>
      {selected ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2">
          <div className="min-w-0 pt-1">
            <p className="text-lg leading-snug font-bold [overflow-wrap:anywhere] text-secondary">
              <Check aria-hidden="true" data-clinic-choice={type} className="mr-1 inline-block size-3 text-primary" />
              {selected}
            </p>
            {detail ? <p className="mt-1 text-xs leading-relaxed text-foreground/80">{detail}</p> : null}
          </div>
          <Button
            shape="pill"
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${type} selection`}
            className="size-11"
            onClick={() => {
              onRemove()
              browse.current?.focus({ preventScroll: true })
            }}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
      ) : null}
      <Button
        ref={browse}
        type="button"
        variant="link"
        className="min-h-11 justify-start gap-2 p-0 text-left text-xs font-bold whitespace-normal text-primary-hover"
        onClick={onBrowse}
      >
        {selected ? `Change ${type}` : `Choose a ${type}`}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
    </div>
  )
}
