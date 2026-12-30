'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import Link from '@/components/molecules/Link/NavigationLink'
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/atoms/card'
import { Field, FieldError } from '@/components/atoms/field'
import { Input } from '@/components/atoms/input'
import { Label } from '@/components/atoms/label'
import { Button } from '@/components/atoms/button'
import { Alert } from '@/components/atoms/alert'
import { updateSupabasePassword } from '@/auth/utilities/supabasePassword'
import { invitationBinding } from '@/auth/utilities/invitationSession'
import { isSupabasePasswordRejection, isTemporarySupabaseAuthError } from '@/auth/utilities/supabaseAuthPolicy'
import { createClient } from '@/auth/utilities/supaBaseClient'
import { verifyEmailSession } from '@/auth/utilities/sessionAuthentication'
import { prepareInvitationSession, InvitationVerificationUnavailable } from '@/auth/utilities/hydrateSessionFromHash'
import { resolvePasswordResetLoginTarget, type PasswordResetLoginTarget } from '@/auth/utilities/loginRedirects'
import { usePublicFormValidation } from '@/components/molecules/PublicFormValidation'

function focusPassword(input: HTMLInputElement | null) {
  input?.focus()
}

function focusAfterRetry(input: HTMLInputElement | null) {
  if (input && document.activeElement === document.body) input.focus()
}

const expiredRecoveryHref = '/auth/password/reset?reason=expired'

const passwordSchema = z
  .object({
    password: z.string().min(8, 'Password must be at least 8 characters.'),
    confirmPassword: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })

type PasswordState = z.infer<typeof passwordSchema>

async function currentInviteSession(supabase: ReturnType<typeof createClient>, expected: string | undefined) {
  try {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession()
    if (isTemporarySupabaseAuthError(error)) return { status: 'unavailable' } as const
    if (error || !session?.user?.id || !expected) return { status: 'invalid' } as const
    const proof = await verifyEmailSession(supabase.auth, session.access_token, session.user.id)
    if (proof.status !== 'verified') return proof
    if ((await invitationBinding(proof)) !== expected) return { status: 'invalid' } as const
    return {
      status: 'verified',
      subject: proof.subject,
      accessToken: session.access_token,
      userType: session.user.app_metadata?.user_type,
    } as const
  } catch {
    return { status: 'unavailable' } as const
  }
}

function InviteCompleteForm({ clinicLoginHref, error }: { clinicLoginHref?: string; error?: string }) {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const sessionFromLink = useRef<ReturnType<typeof prepareInvitationSession> | undefined>(undefined)
  const [retrySession, setRetrySession] = useState<(() => Promise<void>) | null>(null)
  const [retryStarted, setRetryStarted] = useState(false)
  const [isSessionReady, setSessionReady] = useState(false)
  const [loginTarget, setLoginTarget] = useState<PasswordResetLoginTarget>(() =>
    resolvePasswordResetLoginTarget(undefined, clinicLoginHref),
  )
  const formValidation = usePublicFormValidation({
    messages: {
      confirmPassword: { valueMissing: 'Confirm your new password.' },
      password: {
        tooShort: 'Password must be at least 8 characters.',
        valueMissing: 'This field is required.',
      },
    },
  })

  const [formState, setFormState] = useState<{ status: 'idle' | 'saving'; error: string | null; success: boolean }>({
    status: 'idle',
    error: null,
    success: false,
  })

  const verifyInviteSession = useCallback(
    (form: HTMLFormElement | null) => {
      if (!form) return
      let active = true

      const checkSession = async () => {
        if (!active) return
        setRetrySession(null)
        if (error) {
          router.replace(expiredRecoveryHref)
          return
        }

        let expected: string | undefined
        try {
          sessionFromLink.current ??= prepareInvitationSession(supabase)
          expected = await sessionFromLink.current()
        } catch (failure) {
          if (!active) return
          if (failure instanceof InvitationVerificationUnavailable) setRetrySession(() => checkSession)
          else router.replace(expiredRecoveryHref)
          return
        }

        const session = await currentInviteSession(supabase, expected)
        if (!active) return
        if (session.status === 'unavailable') {
          setRetrySession(() => checkSession)
          return
        }
        if (session.status !== 'verified') {
          router.replace(expiredRecoveryHref)
          return
        }

        setLoginTarget(resolvePasswordResetLoginTarget(session.userType, clinicLoginHref))
        setSessionReady(true)
      }

      queueMicrotask(() => {
        if (active) void checkSession()
      })

      return () => {
        active = false
      }
    },
    [clinicLoginHref, error, router, supabase],
  )

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isSessionReady) return

    setRetryStarted(false)
    setFormState((prev) => ({ ...prev, error: null, success: false }))

    const form = event.currentTarget
    if (!formValidation.validateForm(form)) return

    const formData = new FormData(form)
    const payload: PasswordState = {
      password: String(formData.get('password') ?? ''),
      confirmPassword: String(formData.get('confirmPassword') ?? ''),
    }

    const validation = passwordSchema.safeParse(payload)

    if (!validation.success) {
      const message = validation.error.issues[0]?.message ?? 'Enter a valid password.'
      const fieldName = validation.error.issues[0]?.path[0]

      if (fieldName === 'password' || fieldName === 'confirmPassword') {
        formValidation.setCustomFieldError(fieldName, message)
        document.getElementById(fieldName)?.focus()
      } else {
        setFormState({ status: 'idle', error: message, success: false })
      }
      return
    }

    setFormState({ status: 'saving', error: null, success: false })

    const current = await currentInviteSession(supabase, await sessionFromLink.current?.())
    if (current.status === 'unavailable') {
      setFormState({ status: 'idle', error: 'We could not verify your session. Please try again.', success: false })
      return
    }
    if (current.status !== 'verified') {
      setSessionReady(false)
      router.replace(expiredRecoveryHref)
      return
    }

    const result = await updateSupabasePassword(current.accessToken, validation.data.password).catch(() => null)
    if (isSupabasePasswordRejection(result?.error)) {
      setFormState({ status: 'idle', error: null, success: false })
      formValidation.setCustomFieldError(
        'password',
        result.error.code === 'weak_password'
          ? 'Choose a stronger password.'
          : 'Choose a password you have not used for this account.',
      )
      return
    }
    if (result?.data.user?.id !== current.subject) {
      setFormState({ status: 'idle', error: 'Unable to set your password. Please try again.', success: false })
      return
    }

    setFormState({ status: 'idle', error: null, success: true })
    formValidation.clearAllFieldErrors()
  }

  const isSaving = formState.status === 'saving'
  const isRetrying = retryStarted && !isSessionReady && !retrySession
  const passwordRef =
    formValidation.getFieldError('password') && !isSaving
      ? focusPassword
      : retryStarted && isSessionReady
        ? focusAfterRetry
        : undefined

  return (
    <div className="flex items-start justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-center text-2xl">Set your password</CardTitle>
          <CardDescription className="text-center">Set a password to finish creating your account.</CardDescription>
        </CardHeader>
        <CardContent className="pt-6">
          <form
            ref={verifyInviteSession}
            className="space-y-4"
            onSubmit={handleSubmit}
            onInvalid={formValidation.handleInvalid}
            noValidate
          >
            {(retrySession || isRetrying) && (
              <div className="space-y-3">
                {isRetrying ? (
                  <Alert variant="info" role="status">
                    Checking your invitation…
                  </Alert>
                ) : (
                  <Alert variant="error" role="alert">
                    We could not verify your invitation. Check your connection and try again.
                  </Alert>
                )}
                <Button
                  type="button"
                  className="w-full aria-disabled:cursor-wait aria-disabled:opacity-60"
                  aria-disabled={isRetrying}
                  onClick={() => {
                    if (!retrySession) return
                    setRetryStarted(true)
                    void retrySession()
                  }}
                >
                  Try again
                </Button>
              </div>
            )}
            {formState.error && (
              <Alert variant="error" role="alert">
                {formState.error}
              </Alert>
            )}
            {formState.success && (
              <Alert className="space-y-2" variant="success" role="status">
                <p>Password set successfully.</p>
                <p>
                  <Link href={loginTarget.href} className="text-primary hover:underline">
                    Return to sign in
                  </Link>
                  .
                </p>
              </Alert>
            )}
            <Field data-invalid={formValidation.getFieldError('password') ? true : undefined}>
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                ref={passwordRef}
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                disabled={!isSessionReady || isSaving}
                onChange={formValidation.handleFieldChange}
                {...formValidation.getFieldProps('password')}
              />
              <FieldError id={formValidation.getFieldErrorId('password')}>
                {formValidation.getFieldError('password')}
              </FieldError>
            </Field>
            <Field data-invalid={formValidation.getFieldError('confirmPassword') ? true : undefined}>
              <Label htmlFor="confirmPassword">Confirm password</Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                disabled={!isSessionReady || isSaving}
                onChange={formValidation.handleFieldChange}
                {...formValidation.getFieldProps('confirmPassword')}
              />
              <FieldError id={formValidation.getFieldErrorId('confirmPassword')}>
                {formValidation.getFieldError('confirmPassword')}
              </FieldError>
            </Field>
            <Button type="submit" className="w-full" disabled={!isSessionReady || isSaving || formState.success}>
              {isSaving ? 'Updating password...' : 'Set password'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

export default InviteCompleteForm
