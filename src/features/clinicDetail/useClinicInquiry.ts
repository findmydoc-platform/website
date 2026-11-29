import * as React from 'react'

import type { ContactFormFields, ContactFormSelectionError } from './inquiryForm'
import {
  ClinicContactRequestError,
  type ClinicContactRequestSubmitter,
  type ClinicDetailDoctor,
  type ClinicDetailTreatment,
} from './contracts'
import { getInquiryFormTranslator } from '@/features/inquiryRequest/copy'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { sanitizeSelectedId } from './clinicDetailInteraction.logic'

export type UseClinicInquiryArgs = {
  locale?: UiCopyLocale
  clinicId: number
  clinicSlug: string
  doctors: ClinicDetailDoctor[]
  treatments: ClinicDetailTreatment[]
  initialContactFormFields: ContactFormFields
  inquiryCreation: PatientInquiryCreationContext
  onSubmitContactRequest: ClinicContactRequestSubmitter
}

type ContactFormMessageTone = 'success' | 'error'

function createContactRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `contact-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function useClinicInquiry({
  locale = 'en',
  clinicId,
  clinicSlug,
  doctors,
  treatments,
  initialContactFormFields,
  inquiryCreation,
  onSubmitContactRequest,
}: UseClinicInquiryArgs) {
  const t = getInquiryFormTranslator(locale)
  const [selectedDoctorId, setSelectedDoctorId] = React.useState('')
  const [selectedTreatmentId, setSelectedTreatmentId] = React.useState('')
  const [contactFormFields, setContactFormFields] = React.useState<ContactFormFields>(initialContactFormFields)
  const [contactFormMessage, setContactFormMessage] = React.useState<string | null>(null)
  const [contactFormMessageTone, setContactFormMessageTone] = React.useState<ContactFormMessageTone>('success')
  const [contactFormSelectionError, setContactFormSelectionError] = React.useState<ContactFormSelectionError>(null)
  const [isSubmittingContact, setIsSubmittingContact] = React.useState(false)
  const [hasSubmittedContact, setHasSubmittedContact] = React.useState(false)
  const [isPhoneLocked, setIsPhoneLocked] = React.useState(
    inquiryCreation.kind === 'authenticated' && Boolean(inquiryCreation.account.phoneNumber),
  )
  const [requiresReauthentication, setRequiresReauthentication] = React.useState(
    inquiryCreation.kind === 'reauthentication-required',
  )
  const [submittedInquiryHref, setSubmittedInquiryHref] = React.useState<string | null>(null)
  const [preparationRegistrationHref, setPreparationRegistrationHref] = React.useState<string | null>(null)

  const contactSubmitLockedRef = React.useRef(false)
  const contactIdempotencyKeyRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    setSelectedDoctorId('')
    setSelectedTreatmentId('')
    setContactFormFields(initialContactFormFields)
    setContactFormMessage(null)
    setContactFormMessageTone('success')
    setContactFormSelectionError(null)
    setIsSubmittingContact(false)
    setHasSubmittedContact(false)
    setIsPhoneLocked(inquiryCreation.kind === 'authenticated' && Boolean(inquiryCreation.account.phoneNumber))
    setRequiresReauthentication(inquiryCreation.kind === 'reauthentication-required')
    setSubmittedInquiryHref(null)
    setPreparationRegistrationHref(null)
    contactSubmitLockedRef.current = false
    contactIdempotencyKeyRef.current = null
  }, [clinicSlug, initialContactFormFields, inquiryCreation])

  React.useEffect(() => {
    const availableDoctorIds = doctors.map((doctor) => doctor.id)
    const nextSelectedDoctorId = sanitizeSelectedId(selectedDoctorId, availableDoctorIds)

    if (nextSelectedDoctorId !== selectedDoctorId) {
      setSelectedDoctorId(nextSelectedDoctorId)
    }
  }, [doctors, selectedDoctorId])

  React.useEffect(() => {
    const availableTreatmentIds = treatments.map((treatment) => treatment.id)
    const nextSelectedTreatmentId = sanitizeSelectedId(selectedTreatmentId, availableTreatmentIds)

    if (nextSelectedTreatmentId !== selectedTreatmentId) {
      setSelectedTreatmentId(nextSelectedTreatmentId)
    }
  }, [selectedTreatmentId, treatments])

  const handleContactFieldChange = React.useCallback(
    <K extends keyof ContactFormFields>(field: K, value: ContactFormFields[K]) => {
      setContactFormFields(
        (current) =>
          ({
            ...current,
            [field]: value,
          }) as ContactFormFields,
      )
      setHasSubmittedContact(false)
      contactSubmitLockedRef.current = false
      contactIdempotencyKeyRef.current = null
      if (!contactFormSelectionError) {
        setContactFormMessage(null)
        setContactFormMessageTone('success')
      }
    },
    [contactFormSelectionError],
  )

  const handleContactSubmit = React.useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()

      if (contactSubmitLockedRef.current || isSubmittingContact || hasSubmittedContact) {
        return
      }

      if (requiresReauthentication || inquiryCreation.kind === 'reauthentication-required') {
        setContactFormMessageTone('error')
        setContactFormMessage(t('feedback.sessionExpired'))
        return
      }

      if (!selectedDoctorId && !selectedTreatmentId) {
        setContactFormMessageTone('error')
        setContactFormSelectionError('selection')
        setContactFormMessage(t('validation.selection'))
        return
      }

      setIsSubmittingContact(true)
      contactSubmitLockedRef.current = true
      setContactFormMessage(null)
      setContactFormMessageTone('success')
      setContactFormSelectionError(null)

      try {
        const idempotencyKey = contactIdempotencyKeyRef.current ?? createContactRequestKey()
        contactIdempotencyKeyRef.current = idempotencyKey
        const authenticated = inquiryCreation.kind === 'authenticated'
        const result = await onSubmitContactRequest(
          {
            clinicId: String(clinicId),
            doctorId: selectedDoctorId || undefined,
            treatmentId: selectedTreatmentId || undefined,
            ...(authenticated
              ? inquiryCreation.account.phoneNumber
                ? {}
                : { phoneNumber: contactFormFields.phoneNumber }
              : {
                  email: contactFormFields.email,
                  firstName: contactFormFields.firstName,
                  lastName: contactFormFields.lastName,
                  accountAuthorization: contactFormFields.accountAuthorization === true,
                  phoneNumber: contactFormFields.phoneNumber,
                }),
            idempotencyKey,
            journeyLocale: locale,
            treatmentTimeline: contactFormFields.treatmentTimeline || undefined,
            preferredContactWindow: contactFormFields.preferredContactWindow || undefined,
            message: contactFormFields.note,
            consent: contactFormFields.consentAccepted,
          },
          authenticated,
        )

        setContactFormMessageTone('success')
        setContactFormMessage(
          result.preparation
            ? t('feedback.saved', {
                expiresAt: new Intl.DateTimeFormat(locale, {
                  dateStyle: 'short',
                  timeStyle: 'medium',
                  timeZone: 'UTC',
                }).format(new Date(result.preparation.expiresAt)),
              })
            : t('feedback.sent'),
        )
        setPreparationRegistrationHref(
          result.preparation
            ? `${localizedPatientAuthPath('/register/patient', locale)}?inquiry=${encodeURIComponent(result.preparation.reference)}`
            : null,
        )
        setHasSubmittedContact(true)
        setIsPhoneLocked(authenticated)
        setSubmittedInquiryHref(authenticated ? patientInquiriesPath(locale, result.id) : null)
      } catch (error: unknown) {
        setContactFormMessageTone('error')
        setHasSubmittedContact(false)
        contactSubmitLockedRef.current = false
        const reason = error instanceof ClinicContactRequestError ? error.reason : 'failed'
        if (reason === 'sessionExpired') setRequiresReauthentication(true)
        if (reason === 'doctorUnavailable' || reason === 'treatmentUnavailable') {
          setContactFormSelectionError(reason === 'doctorUnavailable' ? 'doctor' : 'treatment')
          setContactFormMessage(t(`validation.${reason}`))
        } else {
          setContactFormMessage(t(`feedback.${reason}`))
        }
      } finally {
        setIsSubmittingContact(false)
      }
    },
    [
      clinicId,
      contactFormFields,
      hasSubmittedContact,
      inquiryCreation,
      isSubmittingContact,
      locale,
      onSubmitContactRequest,
      requiresReauthentication,
      selectedDoctorId,
      selectedTreatmentId,
      t,
    ],
  )

  const resetContactFeedback = React.useCallback(() => {
    setHasSubmittedContact(false)
    contactSubmitLockedRef.current = false
    setContactFormMessage(null)
    setContactFormMessageTone('success')
    setContactFormSelectionError(null)
    contactIdempotencyKeyRef.current = null
  }, [])

  const handleDoctorSelectionChange = React.useCallback(
    (doctorId: string) => {
      setSelectedDoctorId(doctorId)
      resetContactFeedback()
    },
    [resetContactFeedback],
  )

  const handleTreatmentSelectionChange = React.useCallback(
    (treatmentId: string) => {
      setSelectedTreatmentId(treatmentId)
      resetContactFeedback()
    },
    [resetContactFeedback],
  )

  return {
    selectedDoctorId,
    selectedTreatmentId,
    contactFormFields,
    contactFormMessage,
    contactFormMessageTone,
    contactFormSelectionError,
    isSubmittingContact,
    hasSubmittedContact,
    isPhoneLocked,
    requiresReauthentication,
    submittedInquiryHref,
    preparationRegistrationHref,
    handleContactFieldChange,
    handleContactSubmit,
    handleDoctorSelectionChange,
    handleTreatmentSelectionChange,
    resetContactFeedback,
  }
}
