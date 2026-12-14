'use client'

import type { ComponentProps, ReactNode } from 'react'

import { PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { RecoveryConfirmationView } from '@/app/(frontend)/auth/confirm/RecoveryConfirmationForm'
import { PatientVerificationView } from '@/app/(frontend)/auth/confirm/PatientVerificationForm'
import { RecoveryPasswordView } from '@/app/(frontend)/auth/password/reset/complete/ResetPasswordCompleteForm'
import { PatientVerificationResendForm } from '@/app/(frontend)/register/patient/PatientVerificationResendForm'
import * as LoginForm from '@/components/organisms/Auth/LoginForm'
import { RegistrationForm } from '@/components/organisms/Auth/RegistrationForm'
import type { PatientRegistrationCopy } from '@/features/uiCopy/patientRegistration'
import type { PatientVerificationCopy, PatientVerificationResendCopy } from '@/features/uiCopy/patientVerification'
import type { RecoveryCompletionCopy, RecoveryConfirmationCopy } from '@/features/uiCopy/passwordRecovery'

const noAction = () => undefined
const noSubmission = async () => undefined

export function PatientLoginPreview({
  children,
  invalidCredentials,
  validationMessages,
}: {
  children: ReactNode
  invalidCredentials: string
  validationMessages: ComponentProps<typeof LoginForm.Root>['validationMessages']
}) {
  return (
    <fieldset disabled className="w-full max-w-md">
      <LoginForm.Root
        userTypes="patient"
        className={PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME}
        validationMessages={validationMessages}
        loginHandler={async () => ({ error: invalidCredentials })}
      >
        {children}
      </LoginForm.Root>
    </fieldset>
  )
}

export function PatientRegistrationPreview({
  copy,
  resend,
  loginHref,
  homeHref,
}: {
  copy: PatientRegistrationCopy
  resend: PatientVerificationResendCopy
  loginHref: string
  homeHref: string
}) {
  return (
    <fieldset disabled className="flex w-full max-w-md flex-col gap-6">
      <RegistrationForm
        {...copy}
        containerClassName={PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME}
        links={{ login: { href: loginHref, text: copy.signInLink }, home: { href: homeHref, text: copy.homeLink } }}
        onSubmit={noSubmission}
      />
      <PatientVerificationResendForm copy={resend} onRequest={noSubmission} />
    </fieldset>
  )
}

export function PatientVerificationPreview({
  copy,
  invalid,
  invalidTitle,
}: {
  copy: PatientVerificationCopy
  invalid: boolean
  invalidTitle?: string
}) {
  return (
    <fieldset disabled className="w-full max-w-md">
      <PatientVerificationView
        copy={copy}
        state={invalid ? 'invalid' : 'idle'}
        onConfirm={noAction}
        invalidTitle={invalidTitle}
      />
    </fieldset>
  )
}

export function RecoveryConfirmationPreview({ copy }: { copy: RecoveryConfirmationCopy }) {
  return (
    <fieldset disabled className="w-full max-w-md">
      <RecoveryConfirmationView copy={copy} state="idle" onConfirm={noAction} />
    </fieldset>
  )
}

export function RecoveryCompletionPreview({ copy, invalid }: { copy: RecoveryCompletionCopy; invalid: boolean }) {
  return (
    <fieldset disabled className="w-full max-w-md">
      <RecoveryPasswordView available={!invalid} copy={copy} onComplete={async () => 'invalid'} />
    </fieldset>
  )
}
