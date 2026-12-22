'use client'

import * as React from 'react'
import { ArrowRight, Check, Info, X } from 'lucide-react'
import { Heading } from '@/components/atoms/Heading'
import { RatingStars } from '@/components/molecules/RatingSummary'
import { Button } from '@/components/atoms/button'
import {
  ClinicProfileInquiry,
  type ClinicProfileInquiryProps,
} from '@/components/organisms/ClinicProfile/ClinicProfileInquiry'
import { ClinicProfileReviews, ReviewEntry } from '@/components/organisms/ClinicProfileReviews/ClinicProfileReviews'
import type { ReviewReporting } from '@/components/organisms/ClinicProfileReviews/ReviewReportForm'
import { ClinicProfileSectionHeading } from '@/components/organisms/ClinicProfile/ClinicProfileSectionHeading'
import { clinicInquirySectionId } from '@/i18n/clinicProfilePath'
import type { ClinicDetailData, LoadClinicReviews } from '@/features/clinicDetail/contracts'
import { ClinicProfileExperience } from '@/components/organisms/ClinicProfile/ClinicProfileExperience'
import type { ClinicProfileProps } from '@/components/organisms/ClinicProfile/ClinicProfile'
import { useClinicProfileCopy } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { ClinicProfileFavoriteButton } from '@/components/organisms/ClinicProfile/ClinicProfileFavoriteButton'
import motion from '@/components/organisms/ClinicProfile/ClinicProfileMotion.module.css'
import { visibleSpecialty } from '@/components/organisms/ClinicProfile/clinicProfileDisplay'
import {
  cancelClinicMotionOnReduce,
  clinicMotionPreference,
} from '@/components/organisms/ClinicProfile/clinicProfileMotion'

export type ClinicProfileCompleteProps = {
  profileRef?: React.RefCallback<HTMLDivElement>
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
  privacyPolicyHref?: string
  inquiryNotice?: React.ReactNode
  profileNotice?: React.ReactNode
  reviewSubmission?: React.ReactNode
  reviewReporting?: ReviewReporting
  reviewLoader?: LoadClinicReviews
}

export function ClinicProfileComplete({
  data,
  profileRef,
  inquiry,
  favorite,
  share,
  map,
  locationActions,
  privacyPolicyHref,
  inquiryNotice,
  profileNotice,
  reviewSubmission,
  reviewReporting,
  reviewLoader,
}: ClinicProfileCompleteProps) {
  const copy = useClinicProfileCopy()
  const [showMobileAction, setShowMobileAction] = React.useState(true)
  const [lastSelection, setLastSelection] = React.useState<'doctor' | 'treatment'>()
  const experience = React.useRef<HTMLDivElement>(null)
  const inquiryFeedback = React.useRef<HTMLDivElement>(null)
  const inquiryHeading = React.useRef<HTMLHeadingElement>(null)
  const inquiryRail = React.useRef<HTMLElement>(null)
  const focusFrame = React.useRef(0)
  const cancelChoiceMotion = React.useRef<(() => void) | undefined>(undefined)
  const attachProfileExperience = React.useCallback(
    (profile: HTMLDivElement | null) => {
      if (!profile) return
      experience.current = profile
      const detachProfile: unknown = profileRef?.(profile)
      return () => {
        if (typeof detachProfile === 'function') detachProfile()
        else profileRef?.(null)
        experience.current = null
        cancelAnimationFrame(focusFrame.current)
        cancelChoiceMotion.current?.()
      }
    },
    [profileRef],
  )

  const keepFocusAboveInquiryRail = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target
    if (!event.currentTarget.contains(target)) return
    cancelAnimationFrame(focusFrame.current)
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

  const observeInquiryForm = React.useCallback((target: HTMLElement | null) => {
    if (!target) return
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
  }, [])
  const selectedDoctor = data.doctors.find((doctor) => doctor.id === inquiry.selectedDoctorId)
  const selectedTreatment = data.treatments.find((treatment) => treatment.id === inquiry.selectedTreatmentId)
  const removalNotice =
    inquiry.clearedDoctor && selectedTreatment && !inquiry.isSubmitted
      ? copy.inquiry.doctorCleared(inquiry.clearedDoctor, selectedTreatment.name)
      : null
  const announcedSelection =
    lastSelection === 'doctor' ? selectedDoctor : lastSelection === 'treatment' ? selectedTreatment : undefined
  const selectionName = selectedTreatment?.name || selectedDoctor?.name
  const selectedPrice =
    selectedTreatment?.priceFrom != null ? copy.treatmentsPrice(selectedTreatment.priceFrom) : undefined
  const mobileActionVisible = showMobileAction && !inquiry.isSubmitted

  const selectDoctor = (id: string) => {
    if (id === inquiry.selectedDoctorId) return
    const doctor = data.doctors.find((item) => item.id === id)
    inquiry.onDoctorChange(id)
    setLastSelection(doctor ? 'doctor' : undefined)
    animateChoice(doctor ? 'doctor' : null)
  }

  const selectTreatment = (id: string) => {
    if (id === inquiry.selectedTreatmentId) return
    const treatment = data.treatments.find((item) => item.id === id)
    inquiry.onTreatmentChange(id)
    setLastSelection(treatment ? 'treatment' : undefined)
    animateChoice(treatment ? 'treatment' : null)
  }

  function animateChoice(kind: 'doctor' | 'treatment' | null) {
    cancelChoiceMotion.current?.()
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
      if (animation) void animation.finished.finally(unsubscribe).catch(() => undefined)
      else unsubscribe()
    })
    const cancel = () => {
      cancelAnimationFrame(frame)
      animation?.cancel()
    }
    const unsubscribe = cancelClinicMotionOnReduce(cancel, preference)
    cancelChoiceMotion.current = () => {
      unsubscribe()
      cancel()
    }
  }

  return (
    <div ref={attachProfileExperience} className="contents" onFocusCapture={keepFocusAboveInquiryRail}>
      <p role="status" aria-atomic="true" className="sr-only">
        {removalNotice ??
          (!inquiry.isSubmitted && announcedSelection ? copy.inquiry.selectedFor(announcedSelection.name) : null)}
      </p>
      <ClinicProfileExperience
        data={data}
        favorite={favorite}
        share={share}
        map={map}
        locationActions={locationActions}
        privacyPolicyHref={privacyPolicyHref}
        profileNotice={profileNotice}
        selectedDoctorId={inquiry.selectedDoctorId || null}
        selectedTreatmentId={inquiry.selectedTreatmentId || null}
        onDoctorChange={(id) => selectDoctor(id || '')}
        onTreatmentChange={(id) => selectTreatment(id || '')}
        onInquiry={jumpToInquiry}
        reviews={({ openDetail, inPanel }) => (
          <ClinicProfileReviews
            ratingValue={data.trust.ratingValue}
            reviews={data.reviews}
            inPanel={inPanel}
            loadPage={reviewLoader}
            navigation={{ doctors: data.doctors, treatments: data.treatments, openDetail }}
            reporting={reviewReporting}
          />
        )}
        reviewSubmission={reviewSubmission}
        overviewReviews={({ showReviews, openDetail }) =>
          data.reviews.items.length ? (
            <section className="border-t border-border pt-8">
              <ClinicProfileSectionHeading label={copy.reviews.teaser}>
                {copy.reviews.experiences}
              </ClinicProfileSectionHeading>
              <div className="mt-5 flex items-center gap-5">
                {data.trust.ratingValue != null ? (
                  <strong className="shrink-0 text-[42px] leading-none tracking-tight whitespace-nowrap text-secondary sm:text-[44px]">
                    {copy.review.formatRating(data.trust.ratingValue)}{' '}
                    <span className="text-sm font-normal text-secondary/75">/ 5</span>
                  </strong>
                ) : null}
                <div className="flex flex-col items-start gap-1">
                  {data.trust.ratingValue != null ? (
                    <RatingStars
                      value={data.trust.ratingValue}
                      label={copy.review.ratingLabel(data.trust.ratingValue)}
                    />
                  ) : null}
                  <Button
                    type="button"
                    variant="link"
                    onClick={showReviews}
                    className="h-auto min-h-11 p-0 text-xs font-normal text-primary-hover underline"
                  >
                    {copy.reviews.patientCount(data.reviews.totalCount)}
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
                {copy.reviews.read} <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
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
                          {copy.inquiry.heading}
                        </Heading>
                      ) : (
                        <>
                          <p className="text-[10px] font-semibold tracking-widest text-foreground/80 uppercase">
                            {copy.inquiry.nextStep}
                          </p>
                          <Heading
                            as="h2"
                            size="h4"
                            align="left"
                            className="mt-3 leading-tight text-secondary lg:text-[28px]"
                          >
                            {copy.inquiry.cardTitle}
                          </Heading>
                          <p className="mt-3 text-[13px] leading-[1.8] text-foreground/80">
                            {copy.inquiry.cardDescription}
                          </p>
                        </>
                      )}
                      <div className={selectionName ? 'mt-3 space-y-2' : 'mt-5 space-y-1 border-t border-border pt-4'}>
                        {!selectionName ? (
                          <>
                            <p className="text-[10px] font-bold tracking-widest text-foreground/80 uppercase">
                              {copy.inquiry.selection}
                            </p>
                            {data.treatments.length ? (
                              <p className="mt-1 text-xs text-foreground/80">{copy.inquiry.noTreatment}</p>
                            ) : null}
                          </>
                        ) : null}
                        {data.treatments.length ? (
                          <InquiryChoice
                            type="treatment"
                            selected={selectedTreatment?.name}
                            detail={selectedPrice}
                            onBrowse={showTreatments}
                            onRemove={() => selectTreatment('')}
                          />
                        ) : null}
                        {data.doctors.length ? (
                          <InquiryChoice
                            type="doctor"
                            selected={selectedDoctor?.name}
                            detail={selectedDoctor && visibleSpecialty(selectedDoctor.specialty)}
                            onBrowse={showDoctors}
                            onRemove={() => selectDoctor('')}
                          />
                        ) : null}
                        {removalNotice && (
                          <p className="text-xs leading-relaxed [overflow-wrap:anywhere] text-secondary">
                            {removalNotice}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 shrink-0 border-t border-border pt-4 [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:pt-2">
                      <Button
                        shape="pill"
                        type="button"
                        className={`${motion.primaryAction} min-h-11 w-full gap-3 text-[13px] font-bold motion-reduce:transition-none`}
                        onClick={jumpToInquiry}
                      >
                        {copy.inquiry.action}{' '}
                        <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px]" />
                      </Button>
                      <p className="mt-3 text-center text-[11px] text-foreground/80 [@media(max-height:760px)]:mt-2">
                        {copy.inquiry.commitment}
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
                  onDoctorChange={selectDoctor}
                  onTreatmentChange={selectTreatment}
                  clinicName={data.clinicName}
                  sectionId={clinicInquirySectionId}
                  sectionRef={observeInquiryForm}
                  headingRef={inquiryHeading}
                  doctors={data.doctors}
                  treatments={data.treatments}
                  feedbackRef={inquiryFeedback}
                  onShowPrivacy={showPrivacy}
                />
              </div>
            )
          ) : (
            <section id={clinicInquirySectionId} className="mt-16 scroll-mt-20 border-t pt-12" tabIndex={-1}>
              <Heading
                as="h2"
                size="h4"
                align="left"
                className="text-2xl font-semibold tracking-normal text-secondary lg:text-2xl"
              >
                {copy.inquiry.online}
              </Heading>
              <p className="mt-3 text-secondary/75">{copy.inquiry.unavailable}</p>
            </section>
          )
        }
      />
      {available ? (
        <section
          ref={inquiryRail}
          data-clinic-inquiry-rail
          aria-label={copy.inquiry.summary}
          inert={!mobileActionVisible}
          aria-hidden={!mobileActionVisible}
          className={`${motion.inquiryRail} fixed inset-x-0 bottom-0 z-30 flex min-h-[69px] items-center justify-between gap-3 border-t bg-background px-6 pt-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-lg min-[600px]:gap-[18px] min-[600px]:px-8 lg:hidden`}
        >
          {removalNotice && <MobileRemovalNotice key={removalNotice} message={removalNotice} />}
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
                <span className="block text-secondary">{copy.inquiry.nextStep}</span>
                <span className="block text-[11px] leading-snug font-normal text-foreground/80">
                  {copy.inquiry.questions}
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
            {copy.inquiry.action}{' '}
            <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-3.5 min-[600px]:size-4" />
          </Button>
        </section>
      ) : null}
    </div>
  )
}

function MobileRemovalNotice({ message }: { message: string }) {
  return (
    <div
      aria-hidden="true"
      className={`${motion.removalNotice} pointer-events-none absolute bottom-full left-1/2 mb-6 flex w-max max-w-[min(37.5rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-secondary px-3.5 py-3 text-[11px] leading-relaxed text-secondary-foreground shadow-lg min-[600px]:text-xs [@media(max-height:400px)]:mb-1 [@media(max-height:400px)]:py-1.5`}
    >
      <Info className="size-4 shrink-0" />
      <span className="[overflow-wrap:anywhere] [@media(max-height:400px)]:line-clamp-2">{message}</span>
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
  const copy = useClinicProfileCopy()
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
            aria-label={type === 'treatment' ? copy.inquiry.removeTreatment : copy.inquiry.removeDoctor}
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
        {type === 'treatment'
          ? selected
            ? copy.inquiry.changeTreatment
            : copy.inquiry.chooseTreatment
          : selected
            ? copy.inquiry.changeDoctor
            : copy.inquiry.chooseDoctor}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
    </div>
  )
}
