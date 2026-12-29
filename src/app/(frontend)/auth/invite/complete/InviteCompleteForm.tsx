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
import { createClient } from '@/auth/utilities/supaBaseClient'
import { verifyEmailSession } from '@/auth/utilities/sessionAuthentication'
import { hydrateSessionFromHash } from '@/auth/utilities/hydrateSessionFromHash'
import { resolvePasswordResetLoginTarget, type PasswordResetLoginTarget } from '@/auth/utilities/loginRedirects'
import { usePublicFormValidation } from '@/components/molecules/PublicFormValidation'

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

async function currentInviteSession(supabase: ReturnType<typeof createClient>) {
  try {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession()
    if (error || !session?.user?.id) return null
    const proof = await verifyEmailSession(supabase.auth, session.access_token, session.user.id)
    if (proof.status !== 'verified') return null
    return { subject: proof.subject, sessionId: proof.sessionId, userType: session.user.app_metadata?.user_type }
  } catch {
    return null
  }
}

function InviteCompleteForm({ clinicLoginHref, error }: { clinicLoginHref?: string; error?: string }) {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const sessionFromLink = useRef<ReturnType<typeof hydrateSessionFromHash> | undefined>(undefined)
  const invitation = useRef<Awaited<ReturnType<typeof currentInviteSession>>>(null)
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
        if (error) {
          router.replace(expiredRecoveryHref)
          return
        }

        try {
          sessionFromLink.current ??= hydrateSessionFromHash(supabase)
          await sessionFromLink.current
        } catch (_setSessionError) {
          if (active) {
            router.replace(expiredRecoveryHref)
          }
          return
        }

        const session = await currentInviteSession(supabase)
        if (!active) return

        if (!session) {
          router.replace(expiredRecoveryHref)
          return
        }

        invitation.current = session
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

    const current = await currentInviteSession(supabase)
    if (
      !current ||
      current.subject !== invitation.current?.subject ||
      current.sessionId !== invitation.current.sessionId
    ) {
      setSessionReady(false)
      router.replace(expiredRecoveryHref)
      return
    }

    const { error } = await supabase.auth.updateUser({ password: validation.data.password })

    if (error) {
      setFormState({ status: 'idle', error: error.message || 'Unable to set your password.', success: false })
      return
    }

    setFormState({ status: 'idle', error: null, success: true })
    formValidation.clearAllFieldErrors()
  }

  const isSaving = formState.status === 'saving'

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
            {formState.error && <Alert variant="error">{formState.error}</Alert>}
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
