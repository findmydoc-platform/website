'use client'

import { useCallback, useId, useRef, useState, type FormEvent } from 'react'

import { Button } from '@/components/atoms/button'
import { Field, FieldError } from '@/components/atoms/field'
import { Label } from '@/components/atoms/label'
import { Textarea } from '@/components/atoms/textarea'
import { UiLink } from '@/components/molecules/Link'
import { usePublicFormValidation } from '@/components/molecules/PublicFormValidation'
import type { ReportReview, ReviewReportResult } from '@/features/clinicDetail/reviewReport'
import type { ClinicReviewsCopy } from '@/features/clinicDetail/reviewsCopy'

export type ReviewReporting = { submit: ReportReview; loginHref: string }

export function ReviewReportForm({
  reviewId,
  reporting,
  copy,
}: {
  reviewId: string
  reporting: ReviewReporting
  copy: ClinicReviewsCopy['report']
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<ReviewReportResult | null>(null)
  const inFlight = useRef(false)
  const reason = useRef<HTMLTextAreaElement>(null)
  const focusConfirmation = useRef(false)
  const validation = usePublicFormValidation({ messages: { reason: { valueMissing: copy.invalid } } })
  const reasonError = validation.getFieldError('reason')

  const showConfirmation = useCallback(
    (confirmation: HTMLParagraphElement | null) => {
      if (result === 'received' && focusConfirmation.current) confirmation?.focus()
    },
    [result],
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    setResult(null)
    const form = event.currentTarget
    if (!validation.validateForm(form)) return

    const value = reason.current?.value.trim() ?? ''
    if (!value) {
      validation.setCustomFieldError('reason', copy.invalid)
      reason.current?.focus()
      return
    }

    inFlight.current = true
    setSubmitting(true)
    try {
      const outcome = await reporting.submit(reviewId, value)
      focusConfirmation.current = form.contains(document.activeElement)
      setResult(outcome)
    } catch {
      setResult('failed')
    } finally {
      inFlight.current = false
      setSubmitting(false)
    }
  }

  return (
    <div>
      <p
        ref={showConfirmation}
        role="status"
        tabIndex={-1}
        className={result === 'received' ? 'rounded-lg bg-primary/5 p-4 text-sm text-secondary' : 'sr-only'}
      >
        {result === 'received' ? copy.received : submitting ? copy.submitting : null}
      </p>
      {result !== 'received' ? (
        <>
          <Button
            type="button"
            variant="link"
            className="min-h-11 px-0"
            aria-expanded={open}
            aria-controls={`${id}-form`}
            disabled={submitting}
            onClick={() => setOpen((value) => !value)}
          >
            {copy.open}
          </Button>
          <form
            hidden={!open}
            id={`${id}-form`}
            aria-label={copy.open}
            noValidate
            onInvalid={validation.handleInvalid}
            onSubmit={submit}
          >
            <fieldset className="min-w-0 space-y-3 py-2">
              <Field data-invalid={reasonError ? true : undefined}>
                <Label htmlFor={`${id}-reason`}>{copy.reason}</Label>
                <p id={`${id}-guidance`} className="text-sm text-supporting-foreground">
                  {copy.guidance}
                </p>
                <Textarea
                  className="ph-no-capture ph-mask"
                  ref={reason}
                  id={`${id}-reason`}
                  name="reason"
                  required
                  readOnly={submitting}
                  maxLength={2000}
                  rows={3}
                  onChange={validation.handleFieldChange}
                  {...validation.getFieldProps('reason', `${id}-guidance`)}
                />
                <FieldError id={validation.getFieldErrorId('reason')}>{reasonError}</FieldError>
              </Field>
              <Button type="submit" aria-disabled={submitting} className="aria-disabled:opacity-50">
                {submitting ? copy.submitting : copy.submit}
              </Button>
            </fieldset>
            {result ? (
              <div className="space-y-2">
                <FieldError>{result === 'reauthenticate' ? copy.failed : copy[result]}</FieldError>
                {result === 'reauthenticate' ? (
                  <UiLink href={reporting.loginHref} appearance="secondary">
                    {copy.signIn}
                  </UiLink>
                ) : null}
              </div>
            ) : null}
          </form>
        </>
      ) : null}
    </div>
  )
}
