'use client'

import * as React from 'react'
import {
  ClinicProfileComplete,
  type ClinicProfileCompleteProps,
} from '@/components/templates/ClinicProfileComplete/ClinicProfileComplete'
import { ClinicProfileCopyContext } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import type { ClinicProfileCopy } from './profileCopy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { ClinicContactRequestSubmitter, PatientInquiryCreationContext } from './contracts'
import type { ContactFormFields } from './inquiryForm'
import { useClinicInquiry } from './useClinicInquiry'

type ClinicProfileAdapterProps = Omit<ClinicProfileCompleteProps, 'inquiry'> & {
  locale?: UiCopyLocale
  copy: ClinicProfileCopy
  consentEvidence?: string
  preview?: boolean
  onInquiryEdit?: () => void
  inquiryCreation: PatientInquiryCreationContext
  onSubmitContactRequest: ClinicContactRequestSubmitter
}

export function ClinicProfileAdapter(props: ClinicProfileAdapterProps) {
  const account = props.inquiryCreation.kind === 'authenticated' ? props.inquiryCreation.account : null
  const context = JSON.stringify([
    props.data.clinicSlug,
    account?.id,
    account?.firstName,
    account?.lastName,
    account?.email,
    account?.phoneNumber,
    props.inquiryCreation.kind === 'authenticated' ? props.inquiryCreation.loginHref : undefined,
  ])
  const [formSession, setFormSession] = React.useState({ context, revision: 0 })
  if (formSession.context !== context) {
    setFormSession({ context, revision: formSession.revision + 1 })
  }
  return <ClinicProfileInquiryContext key={formSession.revision} {...props} />
}

function ClinicProfileInquiryContext({
  data,
  locale = 'en',
  copy,
  consentEvidence,
  preview,
  onInquiryEdit,
  inquiryCreation,
  onSubmitContactRequest,
  ...profile
}: ClinicProfileAdapterProps) {
  const kind = inquiryCreation.kind
  const {
    id = '',
    firstName = '',
    lastName = '',
    email = '',
    phoneNumber = '',
  } = inquiryCreation.kind === 'authenticated' ? inquiryCreation.account : {}
  const loginHref = inquiryCreation.kind === 'guest' ? undefined : inquiryCreation.loginHref
  const stableCreation = React.useMemo<PatientInquiryCreationContext>(() => {
    if (kind === 'guest') return { kind }
    return {
      kind,
      loginHref: loginHref!,
      account: { id, firstName, lastName, email, phoneNumber },
    }
  }, [kind, loginHref, id, firstName, lastName, email, phoneNumber])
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
    feedback: copy.feedback,
    consentEvidence,
    preview,
    clinicId: data.clinicId,
    clinicSlug: data.clinicSlug,
    doctors: data.doctors,
    treatments: data.treatments,
    initialContactFormFields: initialFields,
    inquiryCreation: stableCreation,
    onSubmitContactRequest,
  })
  return (
    <ClinicProfileCopyContext.Provider value={copy}>
      <ClinicProfileComplete
        {...profile}
        data={data}
        inquiry={{
          clearedDoctor: state.clearedDoctor,
          fields: state.contactFormFields,
          consentAccepted:
            state.contactFormFields.consentAccepted &&
            (stableCreation.kind !== 'guest' || state.contactFormFields.accountAuthorization === true),
          isGuest: stableCreation.kind === 'guest',
          isPhoneLocked: state.isPhoneLocked,
          reauthenticationHref:
            state.requiresReauthentication && stableCreation.kind === 'authenticated' ? stableCreation.loginHref : null,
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
          onInquiryEdit,
          onConsentChange: (accepted) => {
            state.handleContactFieldChange('consentAccepted', accepted)
            if (stableCreation.kind === 'guest') state.handleContactFieldChange('accountAuthorization', accepted)
          },
          onDoctorChange: state.handleDoctorSelectionChange,
          onTreatmentChange: state.handleTreatmentSelectionChange,
          onSubmit: state.handleContactSubmit,
        }}
      />
    </ClinicProfileCopyContext.Provider>
  )
}
