import Link from '@/components/molecules/Link/NavigationLink'
import type { ReactNode } from 'react'

import { Heading } from '@/components/atoms/Heading'
import * as LoginForm from '@/components/organisms/Auth/LoginForm'
import type { patientLoginCopy } from '@/features/uiCopy/patientLogin'

import { PreparedInquiryConfirmation } from './PreparedInquiryConfirmation'

export function PatientLoginFormContent({
  copy,
  afterRegistration,
  homeHref,
  registrationHref,
  recoveryHref,
  resendHref,
  showResendLink = false,
  defaultEmail,
  statusNotice,
}: {
  copy: Awaited<ReturnType<typeof patientLoginCopy>>
  afterRegistration: boolean
  homeHref: string
  registrationHref: string
  recoveryHref: string
  resendHref: string
  showResendLink?: boolean
  defaultEmail?: string
  statusNotice?: ReactNode
}) {
  const { inquiryConfirmation, inquirySaved, registrationConfirmation } = copy
  const showCheckEmailStatus = afterRegistration && !inquirySaved

  return (
    <>
      {inquiryConfirmation ? (
        <PreparedInquiryConfirmation
          {...inquiryConfirmation}
          resendHref={resendHref}
          resendLabel={copy.requestVerificationEmail}
        />
      ) : showCheckEmailStatus ? (
        <Heading as="h1" size="h4" align="center" className="mb-4">
          {registrationConfirmation.title}
        </Heading>
      ) : (
        <LoginForm.Header title={copy.title} description={copy.description} />
      )}
      <LoginForm.Status
        message={
          inquiryConfirmation
            ? undefined
            : (inquirySaved ?? (showCheckEmailStatus ? registrationConfirmation.message : undefined))
        }
        variant={showCheckEmailStatus ? 'success' : undefined}
      />
      {statusNotice}
      <LoginForm.Form
        className={
          inquiryConfirmation
            ? 'mt-4 border-t border-site-divider pt-4'
            : showCheckEmailStatus
              ? 'border-t border-site-divider pt-4'
              : undefined
        }
      >
        <LoginForm.EmailField label={copy.emailLabel} placeholder={copy.emailPlaceholder} defaultValue={defaultEmail} />
        <LoginForm.PasswordField
          className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:underline [&_a]:underline-offset-4"
          label={copy.passwordLabel}
          forgotPasswordLabel={copy.forgotPassword}
          forgotPasswordHref={recoveryHref}
        />
        <LoginForm.SubmitButton
          loadingText={copy.submitting}
          variant={showCheckEmailStatus || inquiryConfirmation ? 'outline' : 'default'}
        >
          {copy.submit}
        </LoginForm.SubmitButton>
      </LoginForm.Form>
      <LoginForm.Footer>
        {showResendLink && !inquiryConfirmation && (
          <p className="text-sm text-muted-foreground">
            <Link href={resendHref} className="inline-flex min-h-11 items-center text-primary underline">
              {copy.requestVerificationEmail}
            </Link>
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {copy.noAccount}{' '}
          <Link
            href={registrationHref}
            className="inline-flex min-h-11 items-center align-middle text-primary underline underline-offset-4 sm:inline"
          >
            {copy.register}
          </Link>
        </p>
        <p className="text-sm text-muted-foreground">
          <Link
            href={homeHref}
            className="inline-flex min-h-11 items-center align-middle text-primary underline underline-offset-4 sm:inline"
          >
            {copy.backHome}
          </Link>
        </p>
      </LoginForm.Footer>
    </>
  )
}
