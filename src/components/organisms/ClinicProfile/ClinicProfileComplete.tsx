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
    target.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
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
    if (!kind || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const frame = requestAnimationFrame(() => {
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
      visible?.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1)' }], {
        duration: 160,
        easing: 'cubic-bezier(.2,.7,.2,1)',
      })
    })
    return () => cancelAnimationFrame(frame)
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
              <Heading as="h2" size="h4" align="left" className="mt-2 text-[27px] text-secondary lg:text-[32px]">
                Patient experiences
              </Heading>
              <div className="mt-5 flex items-center gap-5">
                {data.trust.ratingValue != null ? (
                  <strong className="shrink-0 text-4xl whitespace-nowrap">
                    {data.trust.ratingValue.toFixed(1)}{' '}
                    <span className="text-sm font-normal text-secondary/75">/ 5</span>
                  </strong>
                ) : null}
                <div className="space-y-1">
                  {data.trust.ratingValue != null ? <RatingStars value={data.trust.ratingValue} /> : null}
                  <Button
                    type="button"
                    variant="link"
                    onClick={showReviews}
                    className="h-auto min-h-11 p-0 text-sm underline"
                  >
                    {data.reviews.totalCount} patient reviews
                  </Button>
                </div>
              </div>
              <div className="mt-4 grid gap-x-6 sm:grid-cols-2">
                {data.reviews.items.slice(0, 2).map((review) => (
                  <ReviewEntry key={review.id} review={review} />
                ))}
              </div>
              <Button type="button" variant="outline" className="mt-2 min-h-11 rounded-full" onClick={showReviews}>
                Read reviews <ArrowRight aria-hidden="true" />
              </Button>
            </section>
          ) : null
        }
        inquiryAside={
          available
            ? ({ showDoctors, showTreatments }) => (
                <div
                  className={`flex max-h-[calc(100dvh-6rem)] flex-col rounded-3xl border border-border bg-card p-5 shadow-sm xl:p-6 ${selectionName ? 'border-primary/25' : ''}`}
                >
                  <div className="min-h-0 [scrollbar-width:thin] overflow-y-auto overscroll-contain">
                    {selectionName ? (
                      <h2 className="text-[27px] font-semibold tracking-tight">Your inquiry</h2>
                    ) : (
                      <>
                        <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">
                          Your next step
                        </p>
                        <h2 className="mt-2 text-[30px] leading-tight font-semibold tracking-tight">
                          Let's talk about
                          <br />
                          your care.
                        </h2>
                        <p className="mt-3 text-sm text-secondary/75">
                          Ask the clinic about your options, costs or planning your visit.
                        </p>
                      </>
                    )}
                    <div className="mt-5 rounded-xl bg-primary/5 px-3 py-2">
                      {!selectionName ? (
                        <>
                          <p className="text-xs font-semibold">Your selection</p>
                          {data.treatments.length ? (
                            <p className="mt-1 text-xs text-secondary/75">No treatment selected yet</p>
                          ) : null}
                        </>
                      ) : null}
                      {data.treatments.length ? (
                        <InquiryChoice
                          type="treatment"
                          selected={selectedTreatment?.name}
                          onBrowse={showTreatments}
                          onRemove={() => state.handleTreatmentSelectionChange('')}
                        />
                      ) : null}
                      {data.doctors.length ? (
                        <InquiryChoice
                          type="doctor"
                          selected={selectedDoctor?.name}
                          onBrowse={showDoctors}
                          onRemove={() => state.handleDoctorSelectionChange('')}
                        />
                      ) : null}
                    </div>
                  </div>
                  <Button type="button" className="mt-4 min-h-11 w-full shrink-0 rounded-full" onClick={jumpToInquiry}>
                    Make an inquiry <ArrowRight aria-hidden="true" />
                  </Button>
                  <p className="mt-2 shrink-0 text-center text-xs text-secondary/75">No commitment. Not a booking.</p>
                </div>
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
        <div
          inert={!mobileActionVisible}
          aria-hidden={!mobileActionVisible}
          className={`fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t bg-background px-6 pt-2.5 pb-[max(.625rem,env(safe-area-inset-bottom))] shadow-lg motion-safe:transition-opacity motion-safe:duration-150 sm:pt-1 sm:pb-[max(.25rem,env(safe-area-inset-bottom))] lg:hidden ${mobileActionVisible ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        >
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold sm:text-sm">
            {selectionName ? (
              <Check
                aria-hidden="true"
                data-clinic-choice={selectedTreatment ? 'treatment' : 'doctor'}
                className="size-3 shrink-0 text-primary"
              />
            ) : null}
            <span className="truncate">{selectionName || 'Your next step'}</span>
          </span>
          <Button
            type="button"
            className="min-h-11 shrink-0 rounded-full px-3 text-xs sm:px-4 sm:text-sm"
            onClick={jumpToInquiry}
          >
            Make an inquiry <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function InquiryChoice({
  type,
  selected,
  onBrowse,
  onRemove,
}: {
  type: 'treatment' | 'doctor'
  selected?: string
  onBrowse: (event: React.MouseEvent<HTMLElement>) => void
  onRemove: () => void
}) {
  const browse = React.useRef<HTMLButtonElement>(null)

  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs">
      {selected ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 font-semibold [overflow-wrap:anywhere]">
          <Check aria-hidden="true" data-clinic-choice={type} className="size-3 shrink-0 text-primary" />
          {selected}
        </span>
      ) : null}
      <Button
        ref={browse}
        type="button"
        variant="link"
        className="min-h-11 justify-start p-0 text-left text-xs whitespace-normal"
        onClick={onBrowse}
      >
        {selected ? `Change ${type}` : `Choose a ${type}`}
      </Button>
      {selected ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${type} selection`}
          className="size-11 shrink-0 rounded-full"
          onClick={() => {
            onRemove()
            browse.current?.focus({ preventScroll: true })
          }}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      ) : null}
    </div>
  )
}
