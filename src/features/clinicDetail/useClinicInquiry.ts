import * as React from 'react'

import type { ContactFormFields, ContactFormSelectionError } from './inquiryForm'
import {
  ClinicContactRequestError,
  type ClinicContactRequestFailure,
  type ClinicContactRequestSubmitter,
  type ClinicDetailDoctor,
  type ClinicDetailTreatment,
  type PatientInquiryCreationContext,
} from './contracts'
import type { InquiryFormFeedback } from '@/features/inquiryRequest/copy'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export type UseClinicInquiryArgs = {
  locale?: UiCopyLocale
  feedback: InquiryFormFeedback
  consentEvidence?: string
  preview?: boolean
  clinicId: number
  clinicSlug: string
  doctors: ClinicDetailDoctor[]
  treatments: ClinicDetailTreatment[]
  initialContactFormFields: ContactFormFields
  inquiryCreation: PatientInquiryCreationContext
  onSubmitContactRequest: ClinicContactRequestSubmitter
}

type ContactFormMessageTone = 'success' | 'error'
type InquiryNotice =
  | { kind: 'saved'; expiresAt: string }
  | { kind: Exclude<ClinicContactRequestFailure, 'sessionExpired'> | 'selection' | 'sent' }

function createContactRequestKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `contact-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function useClinicInquiry({
  locale = 'en',
  feedback,
  consentEvidence,
  preview,
  clinicId,
  doctors,
  treatments,
  initialContactFormFields,
  inquiryCreation,
  onSubmitContactRequest,
}: UseClinicInquiryArgs) {
  const [clearedDoctor, setClearedDoctor] = React.useState<string>()
  const [selectedDoctorId, setSelectedDoctorId] = React.useState('')
  const [selectedTreatmentId, setSelectedTreatmentId] = React.useState('')
  const [fields, setContactFormFields] = React.useState<ContactFormFields>(initialContactFormFields)
  const [acceptedEvidence, setAcceptedEvidence] = React.useState(consentEvidence)
  const [notice, setNotice] = React.useState<InquiryNotice | null>(null)
  const contactFormFields = React.useMemo(
    () =>
      acceptedEvidence === consentEvidence
        ? fields
        : { ...fields, consentAccepted: false, accountAuthorization: false },
    [acceptedEvidence, consentEvidence, fields],
  )
  const contactFormMessage =
    notice?.kind === 'saved' ? feedback.saved(notice.expiresAt) : notice ? feedback[notice.kind] : null
  const [contactFormMessageTone, setContactFormMessageTone] = React.useState<ContactFormMessageTone>('success')
  const [contactFormSelectionError, setContactFormSelectionError] = React.useState<ContactFormSelectionError>(null)
  const [isSubmittingContact, setIsSubmittingContact] = React.useState(false)
  const [hasSubmittedContact, setHasSubmittedContact] = React.useState(false)
  const [isPhoneLocked, setIsPhoneLocked] = React.useState(
    inquiryCreation.kind === 'authenticated' && Boolean(inquiryCreation.account.phoneNumber),
  )
  const [requiresReauthentication, setRequiresReauthentication] = React.useState(false)
  const [submittedInquiryHref, setSubmittedInquiryHref] = React.useState<string | null>(null)
  const [preparationRegistrationHref, setPreparationRegistrationHref] = React.useState<string | null>(null)

  const contactSubmitLockedRef = React.useRef(false)
  const contactIdempotencyKeyRef = React.useRef<string | null>(null)

  if (selectedDoctorId && !doctors.some((doctor) => doctor.id === selectedDoctorId)) setSelectedDoctorId('')
  if (selectedTreatmentId && !treatments.some((treatment) => treatment.id === selectedTreatmentId)) {
    setSelectedTreatmentId('')
  }

  const handleContactFieldChange = React.useCallback(
    <K extends keyof ContactFormFields>(field: K, value: ContactFormFields[K]) => {
      if (field === 'consentAccepted') setAcceptedEvidence(value ? consentEvidence : undefined)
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
        setNotice(null)
        setContactFormMessageTone('success')
      }
    },
    [consentEvidence, contactFormSelectionError],
  )

  const incompatible =
    !hasSubmittedContact &&
    !isSubmittingContact &&
    selectedDoctorId &&
    selectedTreatmentId &&
    !treatments.find((item) => item.id === selectedTreatmentId)?.doctorIds?.includes(selectedDoctorId)

  const handleContactSubmit = React.useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()

      if (contactSubmitLockedRef.current || isSubmittingContact || hasSubmittedContact) {
        return
      }

      if (!selectedDoctorId && !selectedTreatmentId) {
        setContactFormMessageTone('error')
        setContactFormSelectionError('selection')
        setNotice({ kind: 'selection' })
        return
      }

      if (incompatible) return

      setIsSubmittingContact(true)
      setRequiresReauthentication(false)
      contactSubmitLockedRef.current = true
      setNotice(null)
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
              ? {
                  expectedPatientId: inquiryCreation.account.id,
                  ...(!inquiryCreation.account.phoneNumber ? { phoneNumber: contactFormFields.phoneNumber } : {}),
                }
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
            ...(consentEvidence ? { consentEvidence } : {}),
          },
          authenticated,
        )

        setContactFormMessageTone('success')
        setNotice(result.preparation ? { kind: 'saved', expiresAt: result.preparation.expiresAt } : { kind: 'sent' })
        setPreparationRegistrationHref(
          result.preparation && !preview
            ? `${localizedPatientAuthPath('/register/patient', locale)}?inquiry=${encodeURIComponent(result.preparation.reference)}`
            : null,
        )
        setHasSubmittedContact(true)
        setIsPhoneLocked(authenticated)
        setSubmittedInquiryHref(authenticated && !preview ? patientInquiriesPath(locale, result.id) : null)
      } catch (error: unknown) {
        setContactFormMessageTone('error')
        setHasSubmittedContact(false)
        contactSubmitLockedRef.current = false
        const reason = error instanceof ClinicContactRequestError ? error.reason : 'failed'
        if (reason === 'sessionExpired') {
          setRequiresReauthentication(true)
        } else {
          if (reason === 'pairUnavailable') setContactFormSelectionError('pair')
          if (reason === 'doctorUnavailable' || reason === 'treatmentUnavailable') {
            setContactFormSelectionError(reason === 'doctorUnavailable' ? 'doctor' : 'treatment')
          }
          setNotice({ kind: reason })
        }
      } finally {
        setIsSubmittingContact(false)
      }
    },
    [
      clinicId,
      consentEvidence,
      contactFormFields,
      hasSubmittedContact,
      inquiryCreation,
      isSubmittingContact,
      locale,
      onSubmitContactRequest,
      preview,
      selectedDoctorId,
      selectedTreatmentId,
      incompatible,
    ],
  )

  const resetContactFeedback = React.useCallback(() => {
    setHasSubmittedContact(false)
    contactSubmitLockedRef.current = false
    setNotice(null)
    setContactFormMessageTone('success')
    setContactFormSelectionError(null)
    contactIdempotencyKeyRef.current = null
  }, [])

  const handleDoctorSelectionChange = React.useCallback(
    (doctorId: string) => {
      if (doctorId === selectedDoctorId) return
      setClearedDoctor(undefined)
      setSelectedDoctorId(doctorId)
      resetContactFeedback()
    },
    [resetContactFeedback, selectedDoctorId],
  )

  const handleTreatmentSelectionChange = React.useCallback(
    (treatmentId: string) => {
      if (treatmentId === selectedTreatmentId) return
      const treatment = treatments.find((item) => item.id === treatmentId)
      const removed = treatment && selectedDoctorId && !treatment.doctorIds?.includes(selectedDoctorId)
      setClearedDoctor(removed ? doctors.find((doctor) => doctor.id === selectedDoctorId)?.name : undefined)
      if (removed) setSelectedDoctorId('')
      setSelectedTreatmentId(treatmentId)
      resetContactFeedback()
    },
    [doctors, resetContactFeedback, selectedDoctorId, selectedTreatmentId, treatments],
  )

  return {
    clearedDoctor,
    selectedDoctorId,
    selectedTreatmentId,
    contactFormFields,
    contactFormMessage: incompatible ? feedback.pairUnavailable : contactFormMessage,
    contactFormMessageTone: incompatible ? ('error' as const) : contactFormMessageTone,
    contactFormSelectionError: incompatible ? ('pair' as const) : contactFormSelectionError,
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
  }
}
