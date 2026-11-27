'use client'

import * as React from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { Heading } from '@/components/atoms/Heading'
import { RatingStars } from '@/components/molecules/RatingSummary'
import { Button } from '@/components/atoms/button'
import type { ContactFormFields } from '@/components/organisms/ClinicDetail'
import { ClinicProfileInquiry } from './ClinicProfileInquiry'
import { ClinicProfileReviews, ReviewEntry } from '@/components/organisms/ClinicProfileReviews/ClinicProfileReviews'
import { useClinicDetailInteractionState } from '@/components/templates/ClinicDetailConcepts/hooks/useClinicDetailInteractionState'
import type { ClinicContactRequestSubmitter, ClinicDetailData } from '@/features/clinicDetail/contracts'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'
import { ClinicProfileExperience } from './ClinicProfileExperience'
import type { ClinicProfileProps } from './ClinicProfile'
import { ClinicProfileFavoriteButton } from './ClinicProfileFavoriteButton'
import motion from './ClinicProfileMotion.module.css'
import { formatTreatmentPrice, visibleSpecialty } from './clinicProfileDisplay'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'

export type ClinicProfileCompleteProps = {
  data: ClinicDetailData
  inquiryCreation: PatientInquiryCreationContext
  onSubmitContactRequest: ClinicContactRequestSubmitter
  favorite: ClinicProfileProps['favorite']
  share: ClinicProfileProps['share']
  map: ClinicProfileProps['map']
  inquiryNotice?: React.ReactNode
}

export function ClinicProfileComplete({
  data,
  inquiryCreation,
  onSubmitContactRequest,
  favorite,
  share,
  map,
  inquiryNotice,
}: ClinicProfileCompleteProps) {
  const kind = inquiryCreation.kind
  const account = inquiryCreation.kind === 'authenticated' ? inquiryCreation.account : undefined
  const loginHref = inquiryCreation.kind === 'guest' ? undefined : inquiryCreation.loginHref
  const stableCreation = React.useMemo<PatientInquiryCreationContext>(() => {
    if (kind === 'guest') return { kind }
    if (kind === 'reauthentication-required') return { kind, loginHref: loginHref! }
    return {
      kind,
      loginHref: loginHref!,
      account: {
        firstName: account?.firstName || '',
        lastName: account?.lastName || '',
        email: account?.email || '',
        phoneNumber: account?.phoneNumber || '',
      },
    }
  }, [kind, loginHref, account?.firstName, account?.lastName, account?.email, account?.phoneNumber])
  const initialFields = React.useMemo<ContactFormFields>(
    () => ({
      firstName: stableCreation.kind === 'authenticated' ? stableCreation.account.firstName : '',
      lastName: stableCreation.kind === 'authenticated' ? stableCreation.account.lastName : '',
      email: stableCreation.kind === 'authenticated' ? stableCreation.account.email : '',
      phoneNumber: stableCreation.kind === 'authenticated' ? stableCreation.account.phoneNumber : '',
      treatmentTimeline: '',
      preferredContactWindow: '',
      note: '',
      consentAccepted: false,
      accountAuthorization: false,
    }),
    [stableCreation],
  )
  const state = useClinicDetailInteractionState({
    clinicId: data.clinicId,
    clinicSlug: data.clinicSlug,
    doctors: data.doctors,
    heroDoctors: data.doctors,
    sortedTreatments: data.treatments,
    initialContactFormFields: initialFields,
    inquiryCreation: stableCreation,
    furtherTreatmentPageSize: 6,
    onSubmitContactRequest,
  })
  const [showMobileAction, setShowMobileAction] = React.useState(true)
  const experience = React.useRef<HTMLDivElement>(null)
  const inquiryHeading = React.useRef<HTMLHeadingElement>(null)
  const jumpToInquiry = () => {
    const target = inquiryHeading.current
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  const available = data.doctors.length > 0 || data.treatments.length > 0

  React.useEffect(() => {
    const target = state.contactFormRef.current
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
  }, [available, state.contactFormRef])
  const selectedDoctor = data.doctors.find((doctor) => doctor.id === state.selectedDoctorId)
  const selectedTreatment = data.treatments.find((treatment) => treatment.id === state.selectedTreatmentId)
  const selectionName = selectedTreatment?.name || selectedDoctor?.name
  const selectedPrice =
    selectedTreatment?.priceFrom != null ? formatTreatmentPrice(selectedTreatment.priceFrom) : undefined
  const mobileActionVisible = showMobileAction && !state.hasSubmittedContact
  const reviewPanel = <ClinicProfileReviews ratingValue={data.trust.ratingValue} reviews={data.reviews} />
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
    <div ref={experience} className="contents">
      <ClinicProfileExperience
        data={data}
        favorite={favorite}
        share={share}
        map={map}
        selectedDoctorId={state.selectedDoctorId || null}
        selectedTreatmentId={state.selectedTreatmentId || null}
        onDoctorChange={(id) => state.handleDoctorSelectionChange(id || '')}
        onTreatmentChange={(id) => state.handleTreatmentSelectionChange(id || '')}
        onInquiry={jumpToInquiry}
        reviews={reviewPanel}
        overviewReviews={({ showReviews }) =>
          data.reviews.items.length ? (
            <section className="border-t border-border pt-8">
              <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">In their own words</p>
              <Heading
                as="h2"
                size="h4"
                align="left"
                className="mt-2 text-[27px] leading-[1.2] text-secondary lg:text-[32px]"
              >
                Patient experiences
              </Heading>
              <div className="mt-5 flex items-center gap-5">
                {data.trust.ratingValue != null ? (
                  <strong className="shrink-0 text-[42px] leading-none tracking-tight whitespace-nowrap text-secondary sm:text-[44px]">
                    {data.trust.ratingValue.toFixed(1)}{' '}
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
                    {data.reviews.totalCount} patient reviews
                  </Button>
                </div>
              </div>
              <div className="mt-4 grid gap-y-5 sm:grid-cols-2 sm:gap-x-6 sm:[&>*+*]:border-l sm:[&>*+*]:border-border">
                {data.reviews.items.slice(0, 2).map((review) => (
                  <ReviewEntry key={review.id} review={review} preview />
                ))}
              </div>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="mt-2 gap-3 rounded-full motion-reduce:transition-none"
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
                          <p className="mt-3 text-[13px] leading-[1.8] text-foreground/80">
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
                            detail={selectedPrice ? `From ${selectedPrice}` : undefined}
                            onBrowse={showTreatments}
                            onRemove={() => state.handleTreatmentSelectionChange('')}
                          />
                        ) : null}
                        {data.doctors.length ? (
                          <InquiryChoice
                            type="doctor"
                            selected={selectedDoctor?.name}
                            detail={selectedDoctor && visibleSpecialty(selectedDoctor.specialty)}
                            onBrowse={showDoctors}
                            onRemove={() => state.handleDoctorSelectionChange('')}
                          />
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-3 shrink-0 border-t border-border pt-4 [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:pt-2">
                      <Button
                        type="button"
                        className={`${motion.primaryAction} min-h-11 w-full gap-3 rounded-full text-[13px] font-bold motion-reduce:transition-none`}
                        onClick={jumpToInquiry}
                      >
                        Make an inquiry <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px]" />
                      </Button>
                      <p className="mt-3 text-center text-[11px] text-foreground/80 [@media(max-height:760px)]:mt-2">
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
            <div className="mt-11 border-t pt-10 pb-12 sm:mt-14 sm:pt-12">
              {inquiryNotice}
              <ClinicProfileInquiry
                sectionId="clinic-inquiry"
                sectionRef={state.contactFormRef}
                headingRef={inquiryHeading}
                fields={state.contactFormFields}
                inquiryCreation={stableCreation}
                isPhoneLocked={state.isPhoneLocked}
                requiresReauthentication={state.requiresReauthentication}
                submittedInquiryHref={state.submittedInquiryHref}
                preparationRegistrationHref={state.preparationRegistrationHref}
                selectedDoctorId={state.selectedDoctorId}
                selectedTreatmentId={state.selectedTreatmentId}
                doctors={data.doctors}
                treatments={data.treatments}
                message={state.contactFormMessage}
                messageTone={state.contactFormMessageTone}
                selectionError={state.contactFormSelectionError}
                isSubmitting={state.isSubmittingContact}
                isSubmitted={state.hasSubmittedContact}
                feedbackRef={state.contactFormFeedbackRef}
                onFieldChange={state.handleContactFieldChange}
                onDoctorChange={state.handleDoctorSelectionChange}
                onTreatmentChange={state.handleTreatmentSelectionChange}
                onSubmit={state.handleContactSubmit}
              />
            </div>
          ) : (
            <section className="mt-16 border-t pt-12">
              <h2 className="text-2xl font-semibold">Online inquiries</h2>
              <p className="mt-3 text-secondary/75">
                Online inquiries through findmydoc are currently unavailable for this clinic.
              </p>
            </section>
          )
        }
      />
      {available ? (
        <section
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
              <p className="pl-[1.125rem] text-xs font-normal text-secondary/75">From {selectedPrice}</p>
            ) : null}
            {selectionName ? null : (
              <div className="space-y-0.5">
                <span className="block text-secondary">Your next step</span>
                <span className="block text-[11px] leading-snug font-normal text-foreground/80">
                  Questions about your care?
                </span>
              </div>
            )}
          </div>
          <Button
            type="button"
            className={`${motion.primaryAction} min-h-11 min-w-[126px] shrink-0 gap-2 rounded-full px-3 text-[11px] font-bold motion-reduce:transition-none min-[375px]:min-w-[137px] min-[600px]:min-h-[46px] min-[600px]:min-w-[167px] min-[600px]:text-xs`}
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
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${type} selection`}
            className="size-11 rounded-full"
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
