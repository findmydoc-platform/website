'use client'

import * as React from 'react'

import { Button } from '@/components/atoms/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/atoms/dialog'
import { Field, FieldError } from '@/components/atoms/field'
import { Label } from '@/components/atoms/label'
import { Textarea } from '@/components/atoms/textarea'
import { usePublicFormValidation } from '@/components/molecules/PublicFormValidation'
import type {
  InquiryModerationReportCategory,
  InquiryModerationReportInput,
} from '@/features/inquiryModeration/contracts'
import { getInquiryTranslator } from '@/features/uiCopy/inquiry'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export type InquiryReportTarget = Pick<InquiryModerationReportInput, 'inquiryId' | 'targetId' | 'targetType'> & {
  preview: string
}

type MutationResult = { error?: string; ok: boolean }

export type InquiryReportFormValues = {
  category: InquiryModerationReportCategory
  description?: string
}

export type InquiryAppealFormValues = { text: string }

const categories = [
  'harassment-threats',
  'spam-fraud-impersonation',
  'suspected-illegal-content',
  'privacy-concern',
  'other',
] as const satisfies readonly InquiryModerationReportCategory[]

export function inquiryModerationCategoryLabel(locale: UiCopyLocale, value?: string) {
  const category = categories.find((item) => item === value)
  return getInquiryTranslator(locale)(`inbox.moderation.category.${category ?? 'unknown'}`)
}

const reportTitles = {
  conversation: 'inbox.moderation.action.reportConversation',
  message: 'inbox.moderation.action.reportMessage',
  attachment: 'inbox.moderation.action.reportAttachment',
} as const

export function InquiryReportDialog({
  locale,
  onFallbackFocus,
  onOpenChange,
  onSubmit,
  open,
  returnFocusElement,
  target,
}: {
  locale: UiCopyLocale
  onFallbackFocus?: () => void
  onOpenChange: (open: boolean) => void
  onSubmit: (values: InquiryReportFormValues) => Promise<MutationResult>
  open: boolean
  returnFocusElement?: HTMLElement | null
  target?: InquiryReportTarget
}) {
  const [category, setCategory] = React.useState<InquiryModerationReportCategory | ''>('')
  const [description, setDescription] = React.useState('')
  const [error, setError] = React.useState<string>()
  const [status, setStatus] = React.useState<'editing' | 'submitting' | 'submitted'>('editing')
  const reasonRef = React.useRef<HTMLSelectElement>(null)
  const descriptionRef = React.useRef<HTMLTextAreaElement>(null)
  const returnFocusRef = React.useRef<HTMLElement>(null)
  const submittedHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const t = getInquiryTranslator(locale)
  const formValidation = usePublicFormValidation({
    messages: {
      category: { valueMissing: t('inbox.moderation.report.reasonRequired') },
      description: {
        valueMissing: t('inbox.moderation.report.detailsMissing'),
        tooLong: t('inbox.moderation.error.detailsTooLong'),
      },
    },
  })

  React.useEffect(() => {
    if (status === 'submitted') submittedHeadingRef.current?.focus()
  }, [status])

  const handleOpenChange = (nextOpen: boolean) => {
    onOpenChange(nextOpen)
    if (!nextOpen) {
      setCategory('')
      setDescription('')
      setError(undefined)
      setStatus('editing')
      formValidation.clearAllFieldErrors()
    }
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!formValidation.validateForm(event.currentTarget)) return
    if (!target || !category) return
    if (category === 'other' && !description.trim()) {
      formValidation.setCustomFieldError('description', t('inbox.moderation.report.detailsMissing'))
      descriptionRef.current?.focus()
      return
    }
    setError(undefined)
    setStatus('submitting')
    const result = await onSubmit({
      category,
      ...(description ? { description } : {}),
    })
    if (result.ok) setStatus('submitted')
    else {
      setError(result.error ?? t('inbox.moderation.report.failed'))
      setStatus('editing')
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        aria-modal={true}
        closeLabel={t('inbox.moderation.action.close')}
        lang={locale}
        className="max-h-[90svh] overflow-y-auto rounded-xl [--destructive:#b91c1c] [--muted-foreground:#666666]"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current =
            returnFocusElement?.isConnected === true
              ? returnFocusElement
              : document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null
          reasonRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus()
          else onFallbackFocus?.()
        }}
      >
        {status === 'submitted' ? (
          <>
            <DialogHeader className="min-h-10 pr-10 text-left">
              <DialogTitle ref={submittedHeadingRef} tabIndex={-1}>
                {t('inbox.moderation.report.confirmation')}
              </DialogTitle>
              <DialogDescription>{t('inbox.moderation.report.confirmationHelp')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {t('inbox.moderation.action.done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} onInvalid={formValidation.handleInvalid} noValidate>
            <DialogHeader className="min-h-10 pr-10 text-left">
              <DialogTitle>
                {t(target ? reportTitles[target.targetType] : 'inbox.moderation.report.titleFallback')}
              </DialogTitle>
              <DialogDescription>{t('inbox.moderation.report.privacy')}</DialogDescription>
            </DialogHeader>
            <div className="mt-6 space-y-5">
              <div className="rounded-lg border border-border bg-muted/35 px-3 py-3">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t(`inbox.moderation.report.reported.${target?.targetType ?? 'fallback'}`)}
                </p>
                <p className="mt-1 line-clamp-3 text-sm leading-6 text-foreground">{target?.preview}</p>
              </div>
              <Field className="space-y-2" data-invalid={formValidation.getFieldError('category') ? true : undefined}>
                <Label htmlFor="inquiry-report-reason">{t('inbox.moderation.report.reason')}</Label>
                <select
                  ref={reasonRef}
                  id="inquiry-report-reason"
                  aria-label={t('inbox.moderation.report.reason')}
                  {...formValidation.getFieldProps('category')}
                  className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  name="category"
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value as InquiryModerationReportCategory)
                    formValidation.handleFieldChange(event)
                  }}
                  required
                >
                  <option value="">{t('inbox.moderation.report.reasonPlaceholder')}</option>
                  {categories.map((option) => (
                    <option key={option} value={option}>
                      {t(`inbox.moderation.category.${option}`)}
                    </option>
                  ))}
                </select>
                <FieldError id={formValidation.getFieldErrorId('category')}>
                  {formValidation.getFieldError('category')}
                </FieldError>
              </Field>
              <Field
                className="space-y-2"
                data-invalid={formValidation.getFieldError('description') ? true : undefined}
              >
                <Label htmlFor="inquiry-report-description">
                  {t(
                    category === 'other'
                      ? 'inbox.moderation.report.detailsRequired'
                      : 'inbox.moderation.report.detailsOptional',
                  )}
                </Label>
                <Textarea
                  id="inquiry-report-description"
                  ref={descriptionRef}
                  aria-label={t('inbox.moderation.report.details')}
                  {...formValidation.getFieldProps('description')}
                  maxLength={1000}
                  name="description"
                  required={category === 'other'}
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value)
                    formValidation.handleFieldChange(event)
                  }}
                />
                <FieldError id={formValidation.getFieldErrorId('description')}>
                  {formValidation.getFieldError('description')}
                </FieldError>
              </Field>
              <p className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-3 text-sm leading-6 text-foreground">
                {t('inbox.moderation.report.emergency')}
              </p>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {t('inbox.moderation.action.cancel')}
              </Button>
              <Button type="submit" disabled={status === 'submitting' || !target}>
                {t(status === 'submitting' ? 'inbox.moderation.report.submitting' : 'inbox.moderation.report.submit')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function InquiryAppealDialog({
  locale,
  caseId,
  onFallbackFocus,
  onOpenChange,
  onSubmit,
  open,
}: {
  locale: UiCopyLocale
  caseId?: string
  onFallbackFocus?: () => void
  onOpenChange: (open: boolean) => void
  onSubmit: (values: InquiryAppealFormValues) => Promise<MutationResult>
  open: boolean
}) {
  const [text, setText] = React.useState('')
  const [error, setError] = React.useState<string>()
  const [status, setStatus] = React.useState<'editing' | 'submitting' | 'submitted'>('editing')
  const appealRef = React.useRef<HTMLTextAreaElement>(null)
  const returnFocusRef = React.useRef<HTMLElement>(null)
  const submittedHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const submittedOnCloseRef = React.useRef(false)
  const t = getInquiryTranslator(locale)
  const formValidation = usePublicFormValidation({
    messages: {
      appeal: {
        valueMissing: t('inbox.moderation.appeal.required'),
        tooLong: t('inbox.moderation.error.detailsTooLong'),
      },
    },
  })

  React.useEffect(() => {
    if (status === 'submitted') submittedHeadingRef.current?.focus()
  }, [status])

  const handleOpenChange = (nextOpen: boolean) => {
    submittedOnCloseRef.current = !nextOpen && status === 'submitted'
    onOpenChange(nextOpen)
    if (!nextOpen) {
      setText('')
      setError(undefined)
      setStatus('editing')
      formValidation.clearAllFieldErrors()
    }
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!formValidation.validateForm(event.currentTarget)) return
    if (!caseId) return
    if (!text.trim()) {
      formValidation.setCustomFieldError('appeal', t('inbox.moderation.appeal.required'))
      appealRef.current?.focus()
      return
    }
    setStatus('submitting')
    const result = await onSubmit({ text })
    if (result.ok) setStatus('submitted')
    else {
      setError(result.error ?? t('inbox.moderation.appeal.failed'))
      setStatus('editing')
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        aria-modal={true}
        closeLabel={t('inbox.moderation.action.close')}
        lang={locale}
        className="max-h-[90svh] overflow-y-auto rounded-xl [--destructive:#b91c1c] [--muted-foreground:#666666]"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          appealRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (submittedOnCloseRef.current) onFallbackFocus?.()
          else if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus()
          else onFallbackFocus?.()
          submittedOnCloseRef.current = false
        }}
      >
        {status === 'submitted' ? (
          <>
            <DialogHeader className="min-h-10 pr-10 text-left">
              <DialogTitle ref={submittedHeadingRef} tabIndex={-1}>
                {t('inbox.moderation.appeal.confirmation')}
              </DialogTitle>
              <DialogDescription>{t('inbox.moderation.appeal.confirmationHelp')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {t('inbox.moderation.action.done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} onInvalid={formValidation.handleInvalid} noValidate>
            <DialogHeader className="min-h-10 pr-10 text-left">
              <DialogTitle>{t('inbox.moderation.appeal.title')}</DialogTitle>
              <DialogDescription>{t('inbox.moderation.appeal.intro')}</DialogDescription>
            </DialogHeader>
            <Field className="mt-6 space-y-2" data-invalid={formValidation.getFieldError('appeal') ? true : undefined}>
              <Label htmlFor="inquiry-appeal-text">{t('inbox.moderation.appeal.label')}</Label>
              <Textarea
                ref={appealRef}
                id="inquiry-appeal-text"
                aria-label={t('inbox.moderation.appeal.label')}
                {...formValidation.getFieldProps('appeal')}
                maxLength={1000}
                name="appeal"
                required
                value={text}
                onChange={(event) => {
                  setText(event.target.value)
                  formValidation.handleFieldChange(event)
                }}
              />
              <FieldError id={formValidation.getFieldErrorId('appeal')}>
                {formValidation.getFieldError('appeal')}
              </FieldError>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </Field>
            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                {t('inbox.moderation.action.cancel')}
              </Button>
              <Button type="submit" disabled={status === 'submitting' || !caseId}>
                {t(status === 'submitting' ? 'inbox.moderation.appeal.submitting' : 'inbox.moderation.appeal.submit')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
