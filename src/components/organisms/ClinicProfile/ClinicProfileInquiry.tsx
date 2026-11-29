'use client'

import { useClinicProfileLocale } from './clinicProfileLocale'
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
import { formatTreatmentPrice, visibleSpecialty } from './clinicProfileDisplay'
import { getInquiryFormTranslator } from '@/features/inquiryRequest/copy'
import { usePublicFormValidation } from '@/components/molecules/PublicFormValidation'
import {
  inquiryPreferredContactWindowOptions,
  inquiryTreatmentTimelineOptions,
} from '@/features/inquiryRequest/options'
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
  onConsentChange,
  onDoctorChange,
  onTreatmentChange,
  onSubmit,
  onShowPrivacy,
}: ClinicProfileInquiryProps) {
  const locale = useClinicProfileLocale()
  const t = getInquiryFormTranslator(locale)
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
      consent: { valueMissing: t('validation.consent') },
      email: {
        typeMismatch: t('validation.emailInvalid'),
        valueMissing: t('validation.email'),
      },
      firstName: { valueMissing: t('validation.firstName') },
      lastName: { valueMissing: t('validation.lastName') },
      message: { valueMissing: t('validation.message') },
      phoneNumber: { valueMissing: t('validation.phoneNumber') },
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
      onFieldChange(field, event.target.value)
    },
    [formValidation, onFieldChange],
  )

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
          <p className="text-[10px] font-semibold tracking-[0.18em] text-primary uppercase" lang="en">
            Start a conversation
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
            {t.rich('form.heading', { accent: (text) => <span className="text-primary">{text}</span> })}
          </Heading>
        </div>

        <p lang="en" className="max-w-[540px] text-[13px] leading-relaxed text-foreground/80 sm:text-sm">
          Tell us what you have in mind. The clinic can help you understand your options and plan the next step.
        </p>

        <form
          className="space-y-5 pt-3 text-left sm:pt-2 [&_label]:text-left"
          onSubmit={handleSubmit}
          onInvalid={formValidation.handleInvalid}
          aria-busy={isSubmitting}
          aria-label={t('form.name')}
          noValidate
        >
          {formBlocked ? (
            <Alert ref={feedbackRef} variant="error" role="alert" className="text-left" tabIndex={-1}>
              <p>{t('feedback.sessionExpired')}</p>
              {inquiryCreation.kind !== 'guest' ? (
                <UiLink
                  href={inquiryCreation.loginHref}
                  label={t('form.signInAgain')}
                  appearance="inline"
                  className="mt-2 inline-flex"
                />
              ) : null}
            </Alert>
          ) : null}

          <p lang="en" className="text-xs leading-relaxed text-foreground/75">
            Fields marked * are required.
          </p>

          <div className="grid gap-5 sm:grid-cols-2">
            {treatments.length ? (
              <Field>
                <Label htmlFor={`${sectionId}-treatment`} className="text-[13px] font-medium text-secondary">
                  {t('form.treatment')}
                </Label>
                <ClinicInquiryPicker
                  ref={treatmentSelectRef}
                  kind="treatment"
                  id={`${sectionId}-treatment`}
                  label={t('form.treatment')}
                  options={treatments.map((item) => ({
                    id: item.id,
                    name: item.name,
                    keywords: item.category ? [item.category] : [],
                    detail: item.category,
                    trailing: item.priceFrom == null ? undefined : formatTreatmentPrice(item.priceFrom, locale),
                  }))}
                  value={selectedTreatmentId}
                  onChange={onTreatmentChange}
                  invalid={treatmentHasError}
                  describedBy={treatmentDescribedBy}
                />
                {selectedPrice != null ? (
                  <ClinicTreatmentPriceEstimate locale={locale} id={estimatedPriceId} value={selectedPrice} />
                ) : null}
                {selectedTreatmentId ? (
                  <Button
                    type="button"
                    variant="link"
                    className="min-h-11 self-start p-0"
                    onClick={() => {
                      onTreatmentChange('')
                      treatmentSelectRef.current?.focus()
                    }}
                  >
                    <span lang="en">Clear treatment</span>
                  </Button>
                ) : null}
              </Field>
            ) : null}
            {doctors.length ? (
              <Field>
                <Label htmlFor={`${sectionId}-doctor`} className="text-[13px] font-medium text-secondary">
                  {t('form.doctor')}
                </Label>
                <ClinicInquiryPicker
                  ref={doctorSelectRef}
                  kind="doctor"
                  id={`${sectionId}-doctor`}
                  label={t('form.doctor')}
                  options={doctors.map((item) => ({
                    id: item.id,
                    name: item.name,
                    keywords: [visibleSpecialty(item.specialty), ...(item.languages || [])].filter(Boolean),
                    detail: [visibleSpecialty(item.specialty), ...(item.languages || [])].filter(Boolean).join(' · '),
                  }))}
                  value={selectedDoctorId}
                  onChange={onDoctorChange}
                  invalid={doctorHasError}
                  describedBy={doctorDescribedBy}
                />
                {selectedDoctorId ? (
                  <Button
                    type="button"
                    variant="link"
                    className="min-h-11 self-start p-0"
                    onClick={() => {
                      onDoctorChange('')
                      doctorSelectRef.current?.focus()
                    }}
                  >
                    <span lang="en">Clear doctor</span>
                  </Button>
                ) : null}
              </Field>
            ) : null}
            <p id={selectionInstructionId} className="text-xs leading-relaxed text-foreground/80 sm:col-span-2">
              {t('form.selectionInstruction')}
            </p>
          </div>

          <Field className="pt-2 sm:pt-3" data-invalid={formValidation.getFieldError('message') ? true : undefined}>
            <Label htmlFor={`${sectionId}-message`} className="text-[13px] font-medium text-secondary">
              {t('form.message')} <RequiredMarker />
            </Label>
            <Textarea
              id={`${sectionId}-message`}
              name="message"
              className={textAreaClassName}
              placeholder={t('form.messagePlaceholder')}
              value={fields.note}
              onChange={(event) => handleFieldChange('note', event)}
              maxLength={MESSAGE_MAX_LENGTH}
              required
              {...formValidation.getFieldProps('message', messageCountId)}
            />
            <p id={messageCountId} className={`${motion.smallMetadata} text-right`}>
              {fields.note.length} / {MESSAGE_MAX_LENGTH} characters
            </p>
            <FieldError id={formValidation.getFieldErrorId('message')}>
              {formValidation.getFieldError('message')}
            </FieldError>
          </Field>

          {identityLocked ? (
            <p className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm leading-6 text-secondary">
              {t('form.identityLocked')}
            </p>
          ) : null}

          {identityLocked ? (
            <div
              aria-label={t('form.accountDetails')}
              className="grid gap-4 rounded-2xl border border-border bg-muted/35 p-4 md:grid-cols-2"
              role="group"
            >
              {[
                [t('form.firstName'), fields.firstName],
                [t('form.lastName'), fields.lastName],
                [t('form.email'), fields.email],
                ...(isPhoneLocked ? [[t('form.phoneNumber'), fields.phoneNumber]] : []),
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
                    {t('form.firstName')} <RequiredMarker />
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
                    {t('form.lastName')} <RequiredMarker />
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
                    {t('form.phoneNumber')} <RequiredMarker />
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
                    {t('form.email')} <RequiredMarker />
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
                {t('form.phoneNumber')} <RequiredMarker />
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
                {t('form.phoneHelp')}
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
                How Soon Are You Considering Treatment?
              </Label>
              <p id={`${sectionId}-treatmentTimeline-optional`} className="text-xs text-foreground/75">
                Optional
              </p>
              <select
                id={`${sectionId}-treatmentTimeline`}
                name="treatmentTimeline"
                aria-describedby={`${sectionId}-treatmentTimeline-optional`}
                className={selectClassName}
                value={fields.treatmentTimeline}
                onChange={(event) => handleFieldChange('treatmentTimeline', event)}
              >
                <option value="">{t('form.timelinePlaceholder')}</option>
                {inquiryTreatmentTimelineOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(`options.${option.value}`)}
                  </option>
                ))}
              </select>
            </Field>

            <Field>
              <Label
                htmlFor={`${sectionId}-preferredContactWindow`}
                className="text-[13px] leading-tight font-medium text-secondary"
              >
                When Should We Contact You?
              </Label>
              <p id={`${sectionId}-preferredContactWindow-optional`} className="text-xs text-foreground/75">
                Optional
              </p>
              <select
                id={`${sectionId}-preferredContactWindow`}
                name="preferredContactWindow"
                aria-describedby={`${sectionId}-preferredContactWindow-optional`}
                className={selectClassName}
                value={fields.preferredContactWindow}
                onChange={(event) => handleFieldChange('preferredContactWindow', event)}
              >
                <option value="">{t('form.contactWindowPlaceholder')}</option>
                {inquiryPreferredContactWindowOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(`options.${option.value}`)}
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
                  {t('form.consent')}
                  {isGuest ? <span className="mt-2 block">{t('form.accountAuthorization')}</span> : null}
                </Label>
                <p id={consentExplanationId} lang="en" className="mt-2 text-foreground/80">
                  To handle this inquiry and related communication, findmydoc processes the information you provide,
                  including contact details and any health information, and shares it with {clinicName}.
                </p>
                <Button
                  type="button"
                  variant="link"
                  size="clear"
                  aria-haspopup="dialog"
                  className="min-h-11 items-center text-[13px] text-primary-hover underline"
                  onClick={onShowPrivacy}
                >
                  <span lang="en">Privacy information</span>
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
                label={t('form.continueRegistration')}
                appearance="inline"
                className="mt-2 inline-flex font-medium text-secondary underline underline-offset-4"
              />
            ) : null}
            {message && !formBlocked && submittedInquiryHref ? (
              <UiLink
                href={submittedInquiryHref}
                label={t('form.viewSubmitted')}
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
                  ? locale === 'de'
                    ? t('form.saving')
                    : 'Saving inquiry…'
                  : locale === 'de'
                    ? t('form.sending')
                    : 'Sending inquiry…'
                : isSubmitted
                  ? preparationRegistrationHref
                    ? locale === 'de'
                      ? t('form.saved')
                      : 'Inquiry saved, not sent'
                    : locale === 'de'
                      ? t('form.sent')
                      : 'Request sent'
                  : isGuest
                    ? locale === 'de'
                      ? t('form.save')
                      : 'Continue with inquiry'
                    : locale === 'de'
                      ? t('form.send')
                      : 'Send inquiry'}
              {!isSubmitting && !isSubmitted ? (
                <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
              ) : null}
            </Button>
            <p
              id={submitHintId}
              className={`${motion.quietText} max-w-[250px] text-center text-xs leading-relaxed sm:text-left`}
            >
              {isGuest ? 'We send your inquiry after you confirm your account. ' : null}
              <span lang="en">This is an inquiry, not a booking.</span>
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
