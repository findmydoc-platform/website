'use client'

import * as React from 'react'
import {
  ClinicProfileComplete,
  type ClinicProfileCompleteProps,
} from '@/components/templates/ClinicProfileComplete/ClinicProfileComplete'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'
import type { ClinicContactRequestSubmitter } from './contracts'
import type { ContactFormFields } from './inquiryForm'
import { useClinicInquiry } from './useClinicInquiry'

type ClinicProfileAdapterProps = Omit<ClinicProfileCompleteProps, 'inquiry'> & {
  inquiryCreation: PatientInquiryCreationContext
  onSubmitContactRequest: ClinicContactRequestSubmitter
}

export function ClinicProfileAdapter({
  data,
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
    clinicId: data.clinicId,
    clinicSlug: data.clinicSlug,
    doctors: data.doctors,
    treatments: data.treatments,
    initialContactFormFields: initialFields,
    inquiryCreation: stableCreation,
    onSubmitContactRequest,
  })
  return (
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
        onFieldChange: state.handleContactFieldChange,
        onConsentChange: (accepted) => {
          state.handleContactFieldChange('consentAccepted', accepted)
          if (stableCreation.kind === 'guest') state.handleContactFieldChange('accountAuthorization', accepted)
        },
        onDoctorChange: state.handleDoctorSelectionChange,
        onTreatmentChange: state.handleTreatmentSelectionChange,
        onSubmit: state.handleContactSubmit,
      }}
    />
  )
}
