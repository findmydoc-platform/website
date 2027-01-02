'use client'

import { useState } from 'react'
import { confirmPatientEmail, type PatientVerificationResult } from '@/auth/browser/confirmPatientEmail'
import { Alert } from '@/components/atoms/alert'
import { Button } from '@/components/atoms/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/atoms/card'
import { Heading } from '@/components/atoms/Heading'
import { UiLink } from '@/components/molecules/Link'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { PatientVerificationCopy } from '@/features/uiCopy/patientVerification'

export type PatientVerificationState = 'idle' | 'pending' | PatientVerificationResult
export function PatientVerificationForm({
  copy,
  locale = 'de',
  csrf,
  invalidTitle,
  inquiryContinuationPending = false,
}: Readonly<{
  copy: PatientVerificationCopy
  locale?: UiCopyLocale
  csrf: string | null
  invalidTitle?: string
  inquiryContinuationPending?: boolean
}>) {
  const [state, setState] = useState<PatientVerificationState>(
    csrf ? (inquiryContinuationPending ? 'inquiry-continuation' : 'idle') : 'invalid',
  )
  async function confirm() {
    if (!csrf) return
    setState('pending')
    const result = await confirmPatientEmail(csrf)
    setState(result)
    if (result !== 'completed') return
    try {
      window.location.assign(patientInquiriesPath(locale))
    } catch {
      setState('retry')
    }
  }
  return <PatientVerificationView copy={copy} state={state} onConfirm={confirm} invalidTitle={invalidTitle} />
}

export function PatientVerificationView({
  copy,
  state,
  onConfirm,
  invalidTitle,
}: Readonly<{
  copy: PatientVerificationCopy
  state: PatientVerificationState
  onConfirm: () => void
  invalidTitle?: string
}>) {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <Heading as="h1" size="h4" align="center">
          {state === 'invalid' ? (invalidTitle ?? copy.title) : copy.title}
        </Heading>
        {state !== 'invalid' && (
          <CardDescription className="text-center text-foreground">{copy.description}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {state === 'pending' ? (
          <p className="sr-only" role="status">
            {copy.announcementPending}
          </p>
        ) : null}
        {state === 'invalid' ? (
          <Alert variant="error" role="alert">
            {copy.invalid}
          </Alert>
        ) : null}
        {state === 'retry' ? (
          <Alert variant="warning" role="alert">
            {copy.retry}
          </Alert>
        ) : null}
        {state === 'inquiry-continuation' ? (
          <Alert variant="success" role="status">
            {copy.inquiryContinuation}
          </Alert>
        ) : null}
        {state === 'completed' ? (
          <Alert variant="success" role="status">
            {copy.completed}
          </Alert>
        ) : null}
        {state !== 'invalid' && state !== 'completed' ? (
          <Button
            className="h-auto min-h-11 w-full whitespace-normal"
            disabled={state === 'pending'}
            onClick={onConfirm}
          >
            {state === 'pending'
              ? copy.confirming
              : state === 'retry'
                ? copy.retryAction
                : state === 'inquiry-continuation'
                  ? copy.continueAction
                  : copy.confirm}
          </Button>
        ) : null}
        <UiLink
          href={copy.resendHref}
          appearance={state === 'invalid' ? 'default' : 'inline'}
          className={
            state === 'invalid'
              ? 'h-auto min-h-11 w-full text-center whitespace-normal no-underline hover:bg-primary-hover'
              : 'flex min-h-11 items-center text-primary underline underline-offset-4'
          }
        >
          {copy.resendLink}
        </UiLink>
      </CardContent>
    </Card>
  )
}
