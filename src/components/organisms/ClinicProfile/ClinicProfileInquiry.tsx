'use client'

import { useClinicProfileCopy } from './clinicProfileCopy'
import * as React from 'react'
import { ArrowRight } from 'lucide-react'

import { Heading } from '@/components/atoms/Heading'
import { Alert } from '@/components/atoms/alert'
import { Button } from '@/components/atoms/button'
import { Field, FieldError } from '@/components/atoms/field'
import { Input } from '@/components/atoms/input'
import { Label } from '@/components/atoms/label'
import { Textarea } from '@/components/atoms/textarea'
import { UiLink } from '@/components/molecules/Link'
import { ClinicInquiryPicker } from './ClinicInquiryPicker'
import { ClinicTreatmentPriceEstimate } from './ClinicTreatmentPriceEstimate'
import motion from './ClinicProfileMotion.module.css'
import { visibleSpecialty } from './clinicProfileDisplay'
import { usePublicFormValidation } from '@/components/molecules/PublicFormValidation'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'

import type { ClinicDetailDoctor, ClinicDetailTreatment } from '@/features/clinicDetail/contracts'

import type { ContactFormFields, ContactFormSelectionError } from '@/features/clinicDetail/inquiryForm'

type InquiryInputFields = Omit<ContactFormFields, 'consentAccepted' | 'accountAuthorization'>

export type ClinicProfileInquiryProps = {
  clinicName: string
  sectionId: string
  sectionRef: React.RefObject<HTMLElement | null>
  headingRef?: React.Ref<HTMLHeadingElement>
  fields: InquiryInputFields
  consentAccepted: boolean
  inquiryCreation: PatientInquiryCreationContext
  isPhoneLocked: boolean
  requiresReauthentication: boolean
  submittedInquiryHref: string | null
  preparationRegistrationHref?: string | null
  selectedDoctorId: string
  selectedTreatmentId: string
  doctors: ClinicDetailDoctor[]
  treatments: ClinicDetailTreatment[]
  message: string | null
  messageTone: 'success' | 'error'
  selectionError: ContactFormSelectionError
  isSubmitting: boolean
  isSubmitted: boolean
  feedbackRef: React.RefObject<HTMLDivElement | null>
  onFieldChange: <K extends keyof InquiryInputFields>(field: K, value: InquiryInputFields[K]) => void
  onInquiryEdit?: () => void
  onConsentChange: (accepted: boolean) => void
  onDoctorChange: (doctorId: string) => void
  onTreatmentChange: (treatmentId: string) => void
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  onShowPrivacy: React.MouseEventHandler<HTMLButtonElement>
}

const inputClassName =
  'h-12 w-full rounded-full border border-primary/40 bg-transparent px-4 text-[13px] text-secondary outline-hidden motion-safe:transition-colors placeholder:text-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/20 read-only:cursor-not-allowed read-only:border-border read-only:bg-muted read-only:text-secondary/75 aria-invalid:border-destructive/70 aria-invalid:focus:ring-destructive/15'
const textAreaClassName =
  'min-h-[130px] w-full rounded-[20px] border border-primary/40 bg-transparent px-4 py-3 text-[13px] leading-relaxed text-secondary outline-hidden motion-safe:transition-colors placeholder:text-foreground/65 focus:border-primary focus:ring-2 focus:ring-primary/20 aria-invalid:border-destructive/70 aria-invalid:focus:ring-destructive/15'
const selectClassName = `${inputClassName} cursor-pointer border-border`
const MESSAGE_MAX_LENGTH = 3000

function isAutofilled(element: Element): boolean {
  for (const selector of [':autofill', ':-webkit-autofill']) {
    try {
      if (element.matches(selector)) return true
    } catch {
      // An engine can support only one of the standard and prefixed selectors.
    }
  }
  return false
}

function isUserEdit(target: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, event: Event): boolean {
  if (isAutofilled(target)) return false
  if (target instanceof HTMLSelectElement) return true
  // Autofill can present as a replacement without the text supplied by a writing suggestion.
  return (
    event instanceof InputEvent &&
    Boolean(event.inputType) &&
    (event.inputType !== 'insertReplacementText' || (target === document.activeElement && event.data !== null))
  )
}

export function ClinicProfileInquiry({
  clinicName,
  sectionId,
  sectionRef,
  headingRef,
  fields,
  consentAccepted,
  inquiryCreation,
  isPhoneLocked,
  requiresReauthentication,
  submittedInquiryHref,
  preparationRegistrationHref,
  selectedDoctorId,
  selectedTreatmentId,
  doctors,
  treatments,
  message,
  messageTone,
  selectionError,
  isSubmitting,
  isSubmitted,
  feedbackRef,
  onFieldChange,
  onInquiryEdit,
  onConsentChange,
  onDoctorChange,
  onTreatmentChange,
  onSubmit,
  onShowPrivacy,
}: ClinicProfileInquiryProps) {
  const copy = useClinicProfileCopy()
  const headingId = `${sectionId}-heading`
  const feedbackId = `${sectionId}-feedback`
  const messageCountId = `${sectionId}-message-count`
  const consentExplanationId = `${sectionId}-consent-explanation`
  const submitHintId = `${sectionId}-submit-hint`
  const estimatedPriceId = `${sectionId}-estimated-price`
  const selectedPrice = treatments.find((treatment) => treatment.id === selectedTreatmentId)?.priceFrom
  const selectionInstructionId = `${sectionId}-selection-instruction`
  const doctorHasError = selectionError === 'selection' || selectionError === 'doctor'
  const treatmentHasError = selectionError === 'selection' || selectionError === 'treatment'
  const doctorDescribedBy = doctorHasError ? `${selectionInstructionId} ${feedbackId}` : selectionInstructionId
  const treatmentDescribedBy = [
    selectionInstructionId,
    ...(treatmentHasError ? [feedbackId] : []),
    ...(selectedPrice != null ? [estimatedPriceId] : []),
  ].join(' ')
  const identityLocked = inquiryCreation.kind === 'authenticated'
  const isGuest = inquiryCreation.kind === 'guest'
  const formBlocked = requiresReauthentication || inquiryCreation.kind === 'reauthentication-required'
  const doctorSelectRef = React.useRef<HTMLButtonElement | null>(null)
  const treatmentSelectRef = React.useRef<HTMLButtonElement | null>(null)
  const formValidation = usePublicFormValidation({
    messages: {
      consent: { valueMissing: copy.inquiry.confirmAgreement },
      email: {
        typeMismatch: copy.form.validation.emailInvalid,
        valueMissing: copy.form.validation.email,
      },
      firstName: { valueMissing: copy.form.validation.firstName },
      lastName: { valueMissing: copy.form.validation.lastName },
      message: { valueMissing: copy.form.validation.message },
      phoneNumber: { valueMissing: copy.form.validation.phoneNumber },
    },
  })

  React.useEffect(() => {
    if (!message) return

    window.requestAnimationFrame(() => {
      const target =
        messageTone === 'error' && (selectionError === 'selection' || selectionError === 'doctor')
          ? doctorSelectRef.current || treatmentSelectRef.current
          : messageTone === 'error' && selectionError === 'treatment'
            ? treatmentSelectRef.current
            : feedbackRef.current

      if (!target) return

      target.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'center',
      })
      target.focus({ preventScroll: true })
    })
  }, [feedbackRef, message, messageTone, selectionError])

  const handleSubmit = React.useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!formValidation.validateForm(event.currentTarget)) return

      onSubmit(event)
      formValidation.clearAllFieldErrors()
    },
    [formValidation, onSubmit],
  )

  const handleFieldChange = React.useCallback(
    (
      field: keyof InquiryInputFields,
      event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
    ) => {
      formValidation.handleFieldChange(event)
      const { target, nativeEvent } = event
      onFieldChange(field, target.value)
      if (fields[field] !== target.value && isUserEdit(target, nativeEvent)) onInquiryEdit?.()
    },
    [fields, formValidation, onFieldChange, onInquiryEdit],
  )

  const handleDoctorChange = (doctorId: string) => {
    onDoctorChange(doctorId)
    if (selectedDoctorId !== doctorId) onInquiryEdit?.()
  }

  const handleTreatmentChange = (treatmentId: string) => {
    onTreatmentChange(treatmentId)
    if (selectedTreatmentId !== treatmentId) onInquiryEdit?.()
  }

  const handleConsentChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      formValidation.handleFieldChange(event)
      onConsentChange(event.target.checked)
    },
    [formValidation, onConsentChange],
  )

  return (
    <section id={sectionId} ref={sectionRef} className="text-left" tabIndex={-1} aria-labelledby={headingId}>
      <div className="max-w-[800px] space-y-5">
        <div className="space-y-1">
          <p className="text-[10px] font-semibold tracking-[0.18em] text-primary uppercase">
            {copy.inquiry.conversation}
          </p>
          <Heading
            id={headingId}
            ref={headingRef}
            as="h2"
            align="left"
            size="h2"
            tabIndex={-1}
            className="scroll-mt-20 text-[32px] leading-tight text-secondary outline-none sm:text-[38px] md:text-[38px] lg:text-[38px]"
          >
            {copy.form.heading((text) => (
              <span className="text-primary">{text}</span>
            ))}
          </Heading>
        </div>

        <p className="max-w-[540px] text-[13px] leading-relaxed text-foreground/80 sm:text-sm">{copy.inquiry.intro}</p>

        <form
          className="space-y-5 pt-3 text-left sm:pt-2 [&_label]:text-left"
          onSubmit={handleSubmit}
          onInvalid={formValidation.handleInvalid}
          aria-busy={isSubmitting}
          aria-label={copy.form.name}
          noValidate
        >
          {formBlocked ? (
            <Alert ref={feedbackRef} variant="error" role="alert" className="text-left" tabIndex={-1}>
              <p>{copy.form.sessionExpired}</p>
              {inquiryCreation.kind !== 'guest' ? (
                <UiLink
                  href={inquiryCreation.loginHref}
                  label={copy.form.signInAgain}
                  appearance="inline"
                  className="mt-2 inline-flex"
                />
              ) : null}
            </Alert>
          ) : null}

          <p className="text-xs leading-relaxed text-foreground/75">{copy.inquiry.required}</p>

          <div className="grid gap-5 sm:grid-cols-2">
            {treatments.length ? (
              <Field>
                <Label htmlFor={`${sectionId}-treatment`} className="text-[13px] font-medium text-secondary">
                  {copy.form.treatment}
                </Label>
                <ClinicInquiryPicker
                  ref={treatmentSelectRef}
                  kind="treatment"
                  id={`${sectionId}-treatment`}
                  label={copy.form.treatment}
                  options={treatments.map((item) => ({
                    id: item.id,
                    name: item.name,
                    keywords: item.category ? [item.category] : [],
                    detail: item.category,
                    trailing: item.priceFrom == null ? undefined : copy.treatmentsPrice(item.priceFrom),
                  }))}
                  value={selectedTreatmentId}
                  onChange={handleTreatmentChange}
                  invalid={treatmentHasError}
                  describedBy={treatmentDescribedBy}
                />
                {selectedPrice != null ? (
                  <ClinicTreatmentPriceEstimate id={estimatedPriceId} value={selectedPrice} />
                ) : null}
                {selectedTreatmentId ? (
                  <Button
                    type="button"
                    variant="link"
                    className="min-h-11 self-start p-0"
                    onClick={() => {
                      handleTreatmentChange('')
                      treatmentSelectRef.current?.focus()
                    }}
                  >
                    <span>{copy.inquiry.clearTreatment}</span>
                  </Button>
                ) : null}
              </Field>
            ) : null}
            {doctors.length ? (
              <Field>
                <Label htmlFor={`${sectionId}-doctor`} className="text-[13px] font-medium text-secondary">
                  {copy.form.doctor}
                </Label>
                <ClinicInquiryPicker
                  ref={doctorSelectRef}
                  kind="doctor"
                  id={`${sectionId}-doctor`}
                  label={copy.form.doctor}
                  options={doctors.map((item) => ({
                    id: item.id,
                    name: item.name,
                    keywords: [visibleSpecialty(item.specialty), ...(item.languages || [])].filter(Boolean),
                    detail: [visibleSpecialty(item.specialty), ...(item.languages || [])].filter(Boolean).join(' · '),
                  }))}
                  value={selectedDoctorId}
                  onChange={handleDoctorChange}
                  invalid={doctorHasError}
                  describedBy={doctorDescribedBy}
                />
                {selectedDoctorId ? (
                  <Button
                    type="button"
                    variant="link"
                    className="min-h-11 self-start p-0"
                    onClick={() => {
                      handleDoctorChange('')
                      doctorSelectRef.current?.focus()
                    }}
                  >
                    <span>{copy.inquiry.clearDoctor}</span>
                  </Button>
                ) : null}
              </Field>
            ) : null}
            <p id={selectionInstructionId} className="text-xs leading-relaxed text-foreground/80 sm:col-span-2">
              {copy.inquiry.selectionInstruction}
            </p>
          </div>

          <Field className="pt-2 sm:pt-3" data-invalid={formValidation.getFieldError('message') ? true : undefined}>
            <Label htmlFor={`${sectionId}-message`} className="text-[13px] font-medium text-secondary">
              {copy.form.message} <RequiredMarker />
            </Label>
            <Textarea
              id={`${sectionId}-message`}
              name="message"
              className={textAreaClassName}
              placeholder={copy.inquiry.messagePlaceholder}
              value={fields.note}
              onChange={(event) => handleFieldChange('note', event)}
              maxLength={MESSAGE_MAX_LENGTH}
              required
              {...formValidation.getFieldProps('message', messageCountId)}
            />
            <p id={messageCountId} className={`${motion.smallMetadata} text-right`}>
              {copy.inquiry.characters(fields.note.length, MESSAGE_MAX_LENGTH)}
            </p>
            <FieldError id={formValidation.getFieldErrorId('message')}>
              {formValidation.getFieldError('message')}
            </FieldError>
          </Field>

          {identityLocked ? (
            <p className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm leading-6 text-secondary">
              {copy.form.identityLocked}
            </p>
          ) : null}

          {identityLocked ? (
            <div
              aria-label={copy.form.accountDetails}
              className="grid gap-4 rounded-2xl border border-border bg-muted/35 p-4 md:grid-cols-2"
              role="group"
            >
              {[
                [copy.inquiry.firstNameSummary, fields.firstName],
                [copy.inquiry.lastNameSummary, fields.lastName],
                [copy.form.email, fields.email],
                ...(isPhoneLocked ? [[copy.inquiry.phoneSummary, fields.phoneNumber]] : []),
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <p className="text-xs font-semibold tracking-wide text-secondary/75 uppercase">{label}</p>
                  <p className="mt-1 text-sm font-medium break-words text-secondary">{value}</p>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="grid gap-5 md:grid-cols-2">
                <Field data-invalid={formValidation.getFieldError('firstName') ? true : undefined}>
                  <Label htmlFor={`${sectionId}-firstName`} className="text-[13px] font-medium text-secondary">
                    {copy.form.firstName} <RequiredMarker />
                  </Label>
                  <Input
                    id={`${sectionId}-firstName`}
                    type="text"
                    name="firstName"
                    autoComplete="given-name"
                    className={inputClassName}
                    value={fields.firstName}
                    onChange={(event) => handleFieldChange('firstName', event)}
                    maxLength={100}
                    disabled={formBlocked}
                    required
                    {...formValidation.getFieldProps('firstName')}
                  />
                  <FieldError id={formValidation.getFieldErrorId('firstName')}>
                    {formValidation.getFieldError('firstName')}
                  </FieldError>
                </Field>
                <Field data-invalid={formValidation.getFieldError('lastName') ? true : undefined}>
                  <Label htmlFor={`${sectionId}-lastName`} className="text-[13px] font-medium text-secondary">
                    {copy.form.lastName} <RequiredMarker />
                  </Label>
                  <Input
                    id={`${sectionId}-lastName`}
                    type="text"
                    name="lastName"
                    autoComplete="family-name"
                    className={inputClassName}
                    value={fields.lastName}
                    onChange={(event) => handleFieldChange('lastName', event)}
                    maxLength={100}
                    disabled={formBlocked}
                    required
                    {...formValidation.getFieldProps('lastName')}
                  />
                  <FieldError id={formValidation.getFieldErrorId('lastName')}>
                    {formValidation.getFieldError('lastName')}
                  </FieldError>
                </Field>
              </div>
              <div className="grid gap-5 md:grid-cols-2">
                <Field data-invalid={formValidation.getFieldError('phoneNumber') ? true : undefined}>
                  <Label htmlFor={`${sectionId}-phoneNumber`} className="text-[13px] font-medium text-secondary">
                    {copy.form.phoneNumber} <RequiredMarker />
                  </Label>
                  <Input
                    id={`${sectionId}-phoneNumber`}
                    type="tel"
                    name="phoneNumber"
                    autoComplete="tel"
                    placeholder="+49"
                    className={inputClassName}
                    value={fields.phoneNumber}
                    onChange={(event) => handleFieldChange('phoneNumber', event)}
                    maxLength={80}
                    disabled={formBlocked}
                    required
                    {...formValidation.getFieldProps('phoneNumber')}
                  />
                  <FieldError id={formValidation.getFieldErrorId('phoneNumber')}>
                    {formValidation.getFieldError('phoneNumber')}
                  </FieldError>
                </Field>
                <Field data-invalid={formValidation.getFieldError('email') ? true : undefined}>
                  <Label htmlFor={`${sectionId}-email`} className="text-[13px] font-medium text-secondary">
                    {copy.form.email} <RequiredMarker />
                  </Label>
                  <Input
                    id={`${sectionId}-email`}
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    className={inputClassName}
                    value={fields.email}
                    onChange={(event) => handleFieldChange('email', event)}
                    maxLength={254}
                    disabled={formBlocked}
                    required
                    {...formValidation.getFieldProps('email')}
                  />
                  <FieldError id={formValidation.getFieldErrorId('email')}>
                    {formValidation.getFieldError('email')}
                  </FieldError>
                </Field>
              </div>
            </>
          )}

          {identityLocked && !isPhoneLocked ? (
            <Field data-invalid={formValidation.getFieldError('phoneNumber') ? true : undefined}>
              <Label htmlFor={`${sectionId}-phoneNumber`} className="text-[13px] font-medium text-secondary">
                {copy.form.phoneNumber} <RequiredMarker />
              </Label>
              <Input
                id={`${sectionId}-phoneNumber`}
                type="tel"
                name="phoneNumber"
                autoComplete="tel"
                placeholder="+49"
                className={inputClassName}
                value={fields.phoneNumber}
                onChange={(event) => handleFieldChange('phoneNumber', event)}
                maxLength={80}
                disabled={formBlocked}
                required
                {...formValidation.getFieldProps('phoneNumber', `${sectionId}-phoneNumber-help`)}
              />
              <p id={`${sectionId}-phoneNumber-help`} className="text-sm leading-6 text-secondary/75">
                {copy.inquiry.addPhone}
              </p>
              <FieldError id={formValidation.getFieldErrorId('phoneNumber')}>
                {formValidation.getFieldError('phoneNumber')}
              </FieldError>
            </Field>
          ) : null}

          <div className="grid gap-5 md:grid-cols-2">
            <Field>
              <Label
                htmlFor={`${sectionId}-treatmentTimeline`}
                className="text-[13px] leading-tight font-medium text-secondary"
              >
                {copy.inquiry.timeline}
              </Label>
              <p id={`${sectionId}-treatmentTimeline-optional`} className="text-xs text-foreground/75">
                {copy.inquiry.optional}
              </p>
              <select
                id={`${sectionId}-treatmentTimeline`}
                name="treatmentTimeline"
                aria-describedby={`${sectionId}-treatmentTimeline-optional`}
                className={selectClassName}
                value={fields.treatmentTimeline}
                onChange={(event) => handleFieldChange('treatmentTimeline', event)}
              >
                <option value="">{copy.form.timelinePlaceholder}</option>
                {copy.form.timelineOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field>
              <Label
                htmlFor={`${sectionId}-preferredContactWindow`}
                className="text-[13px] leading-tight font-medium text-secondary"
              >
                {copy.inquiry.contactWindow}
              </Label>
              <p id={`${sectionId}-preferredContactWindow-optional`} className="text-xs text-foreground/75">
                {copy.inquiry.optional}
              </p>
              <select
                id={`${sectionId}-preferredContactWindow`}
                name="preferredContactWindow"
                aria-describedby={`${sectionId}-preferredContactWindow-optional`}
                className={selectClassName}
                value={fields.preferredContactWindow}
                onChange={(event) => handleFieldChange('preferredContactWindow', event)}
              >
                <option value="">{copy.form.contactWindowPlaceholder}</option>
                {copy.form.contactWindowOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field data-invalid={formValidation.getFieldError('consent') ? true : undefined}>
            <div className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-background px-4 py-3 text-[13px] leading-relaxed text-secondary">
              <input
                id={`${sectionId}-consent`}
                type="checkbox"
                name="consent"
                className="mt-1 size-4 shrink-0 cursor-pointer rounded border-primary/45 text-primary focus:ring-2 focus:ring-primary/20"
                checked={consentAccepted}
                onChange={handleConsentChange}
                required
                {...formValidation.getFieldProps('consent', consentExplanationId)}
              />
              <div>
                <Label
                  htmlFor={`${sectionId}-consent`}
                  className="inline cursor-pointer text-[13px] leading-relaxed font-normal"
                >
                  {copy.form.consent}
                  {isGuest ? <span className="mt-2 block">{copy.inquiry.accountAuthorization}</span> : null}
                </Label>
                <p id={consentExplanationId} className="mt-2 text-foreground/80">
                  {copy.inquiry.consentExplanation(clinicName)}
                </p>
                <Button
                  type="button"
                  variant="link"
                  size="clear"
                  aria-haspopup="dialog"
                  className="min-h-11 items-center text-[13px] text-primary-hover underline"
                  onClick={onShowPrivacy}
                >
                  <span>{copy.privacy.title}</span>
                </Button>
              </div>
            </div>
            <FieldError id={formValidation.getFieldErrorId('consent')}>
              {formValidation.getFieldError('consent')}
            </FieldError>
          </Field>

          <Alert
            id={feedbackId}
            ref={formBlocked ? undefined : feedbackRef}
            variant={messageTone === 'error' ? 'error' : 'success'}
            role={messageTone === 'error' ? 'alert' : 'status'}
            tabIndex={message ? -1 : undefined}
            className={message && !formBlocked ? 'text-left break-words' : 'sr-only'}
          >
            {!formBlocked ? (message ?? '') : ''}
            {message && !formBlocked && preparationRegistrationHref ? (
              <UiLink
                href={preparationRegistrationHref}
                label={copy.form.continueRegistration}
                appearance="inline"
                className="mt-2 inline-flex font-medium text-secondary underline underline-offset-4"
              />
            ) : null}
            {message && !formBlocked && submittedInquiryHref ? (
              <UiLink
                href={submittedInquiryHref}
                label={copy.form.viewSubmitted}
                appearance="inline"
                className="mt-2 inline-flex"
              />
            ) : null}
          </Alert>

          <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
            <Button
              shape="pill"
              type="submit"
              aria-describedby={submitHintId}
              className={`${motion.primaryAction} min-h-11 w-full gap-3 px-8 font-bold motion-reduce:transition-none sm:w-auto`}
              disabled={formBlocked || isSubmitting || isSubmitted}
            >
              {isSubmitting
                ? isGuest
                  ? copy.inquiry.saving
                  : copy.inquiry.sending
                : isSubmitted
                  ? preparationRegistrationHref
                    ? copy.form.saved
                    : copy.form.sent
                  : isGuest
                    ? copy.inquiry.continue
                    : copy.inquiry.send}
              {!isSubmitting && !isSubmitted ? (
                <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
              ) : null}
            </Button>
            <p
              id={submitHintId}
              className={`${motion.quietText} max-w-[250px] text-center text-xs leading-relaxed sm:text-left`}
            >
              {isGuest ? <>{copy.inquiry.afterConfirmation} </> : null}
              <span>{copy.inquiry.bookingNotice}</span>
            </p>
          </div>
        </form>
      </div>
    </section>
  )
}

function RequiredMarker() {
  return <span aria-hidden="true">*</span>
}
