'use client'

import * as React from 'react'
import {
  ClinicProfileComplete,
  type ClinicProfileCompleteProps,
} from '@/components/templates/ClinicProfileComplete/ClinicProfileComplete'
import { ClinicProfileCopyContext } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { getClinicProfileCopy } from './profileCopy'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { ClinicContactRequestSubmitter } from './contracts'
import type { ContactFormFields } from './inquiryForm'
import { useClinicInquiry } from './useClinicInquiry'

type ClinicProfileAdapterProps = Omit<ClinicProfileCompleteProps, 'inquiry'> & {
  locale?: UiCopyLocale
  onInquiryEdit?: () => void
  inquiryCreation: PatientInquiryCreationContext
  onSubmitContactRequest: ClinicContactRequestSubmitter
}

export function ClinicProfileAdapter({
  data,
  locale = 'en',
  onInquiryEdit,
  inquiryCreation,
  onSubmitContactRequest,
  ...profile
}: ClinicProfileAdapterProps) {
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
  const state = useClinicInquiry({
    locale,
    clinicId: data.clinicId,
    clinicSlug: data.clinicSlug,
    doctors: data.doctors,
    treatments: data.treatments,
    initialContactFormFields: initialFields,
    inquiryCreation: stableCreation,
    onSubmitContactRequest,
  })
  return (
    <ClinicProfileCopyContext.Provider value={getClinicProfileCopy(locale)}>
      <ClinicProfileComplete
        {...profile}
        data={data}
        inquiry={{
          fields: state.contactFormFields,
          consentAccepted:
            state.contactFormFields.consentAccepted &&
            (stableCreation.kind !== 'guest' || state.contactFormFields.accountAuthorization === true),
          inquiryCreation: stableCreation,
          isPhoneLocked: state.isPhoneLocked,
          requiresReauthentication: state.requiresReauthentication,
          submittedInquiryHref: state.submittedInquiryHref,
          preparationRegistrationHref: state.preparationRegistrationHref,
          selectedDoctorId: state.selectedDoctorId,
          selectedTreatmentId: state.selectedTreatmentId,
          message: state.contactFormMessage,
          messageTone: state.contactFormMessageTone,
          selectionError: state.contactFormSelectionError,
          isSubmitting: state.isSubmittingContact,
          isSubmitted: state.hasSubmittedContact,
          onFieldChange: (field, value) => {
            if (state.contactFormFields[field] !== value) onInquiryEdit?.()
            state.handleContactFieldChange(field, value)
          },
          onConsentChange: (accepted) => {
            state.handleContactFieldChange('consentAccepted', accepted)
            if (stableCreation.kind === 'guest') state.handleContactFieldChange('accountAuthorization', accepted)
          },
          onDoctorChange: (id) => {
            if (state.selectedDoctorId !== id) onInquiryEdit?.()
            state.handleDoctorSelectionChange(id)
          },
          onTreatmentChange: (id) => {
            if (state.selectedTreatmentId !== id) onInquiryEdit?.()
            state.handleTreatmentSelectionChange(id)
          },
          onSubmit: state.handleContactSubmit,
        }}
      />
    </ClinicProfileCopyContext.Provider>
  )
}
