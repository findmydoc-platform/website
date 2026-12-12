'use client'

import Link from 'next/link'

import { PreparedInquiryConfirmation } from '@/app/(frontend)/_components/PreparedInquiryConfirmation'
import { PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { RecoveryConfirmationView } from '@/app/(frontend)/auth/confirm/RecoveryConfirmationForm'
import { PatientVerificationView } from '@/app/(frontend)/auth/confirm/PatientVerificationForm'
import { RecoveryPasswordView } from '@/app/(frontend)/auth/password/reset/complete/ResetPasswordCompleteForm'
import { PatientVerificationResendForm } from '@/app/(frontend)/register/patient/PatientVerificationResendForm'
import { Heading } from '@/components/atoms/Heading'
import * as LoginForm from '@/components/organisms/Auth/LoginForm'
import { RegistrationForm } from '@/components/organisms/Auth/RegistrationForm'
import type { patientLoginCopy } from '@/features/uiCopy/patientLogin'
import type { PatientRegistrationCopy } from '@/features/uiCopy/patientRegistration'
import type { PatientVerificationCopy, PatientVerificationResendCopy } from '@/features/uiCopy/patientVerification'
import type { RecoveryCompletionCopy, RecoveryConfirmationCopy } from '@/features/uiCopy/passwordRecovery'

const noAction = () => undefined
const noSubmission = async () => undefined

export function PatientLoginPreview({
  copy,
  checkEmail,
  homeHref,
  registrationHref,
  recoveryHref,
}: {
  copy: Awaited<ReturnType<typeof patientLoginCopy>>
  checkEmail: boolean
  homeHref: string
  registrationHref: string
  recoveryHref: string
}) {
  const hasSavedInquiry = Boolean(copy.inquiryConfirmation)
  return (
    <fieldset disabled className="w-full max-w-md">
      <LoginForm.Root
        userTypes="patient"
        className={PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME}
        validationMessages={copy.validationMessages}
        loginHandler={async () => ({ error: copy.errors.invalidCredentials })}
      >
        {copy.inquiryConfirmation ? (
          <PreparedInquiryConfirmation
            {...copy.inquiryConfirmation}
            resendHref={registrationHref + '#patient-verification-resend'}
            resendLabel={copy.requestVerificationEmail}
          />
        ) : checkEmail ? (
          <Heading as="h1" size="h4" align="center" className="mb-4">
            {copy.registrationConfirmation.title}
          </Heading>
        ) : (
          <LoginForm.Header title={copy.title} description={copy.description} />
        )}
        <LoginForm.Status
          message={checkEmail && !hasSavedInquiry ? copy.registrationConfirmation.message : undefined}
          variant={checkEmail ? 'success' : undefined}
        />
        <LoginForm.Form className={checkEmail ? 'border-t border-site-divider pt-4' : undefined}>
          <LoginForm.EmailField label={copy.emailLabel} placeholder={copy.emailPlaceholder} />
          <LoginForm.PasswordField
            label={copy.passwordLabel}
            forgotPasswordLabel={copy.forgotPassword}
            forgotPasswordHref={recoveryHref}
          />
          <LoginForm.SubmitButton loadingText={copy.submitting} variant={checkEmail ? 'outline' : 'default'}>
            {copy.submit}
          </LoginForm.SubmitButton>
        </LoginForm.Form>
        <LoginForm.Footer>
          <p className="text-sm text-muted-foreground">
            {copy.noAccount}{' '}
            <Link href={registrationHref} className="text-primary underline">
              {copy.register}
            </Link>
          </p>
          <p className="text-sm text-muted-foreground">
            <Link href={homeHref} className="text-primary underline">
              {copy.backHome}
            </Link>
          </p>
        </LoginForm.Footer>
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
