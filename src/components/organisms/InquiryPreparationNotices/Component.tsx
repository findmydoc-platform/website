import { useTranslations } from 'next-intl'
import { Button } from '@/components/atoms/button'
import { UiLink } from '@/components/molecules/Link'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { Fragment, type ReactNode } from 'react'

const actionLinkClassName = 'inline-flex min-h-11 items-center text-foreground underline'

export type InquiryPreparationNoticesProps = {
  locale?: UiCopyLocale
  items: PreparationReceipt[]
  loading: string[]
  unknown?: string[]
  error?: string
  errors?: Record<string, string>
  onRetry: (reference: string) => void
  onCheckStatus?: (reference: string) => void
  signInHref?: string
  inquiryHref?: (inquiryId?: string) => string
  renderSubmitted?: (item: PreparationReceipt) => ReactNode
}

export function InquiryPreparationNotices({
  locale = 'en',
  items,
  loading,
  unknown = [],
  error,
  errors,
  onRetry,
  onCheckStatus,
  renderSubmitted,
  signInHref,
  inquiryHref,
}: InquiryPreparationNoticesProps) {
  const t = useTranslations('website.inquiry')
  if (!items.length && !error) return null
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  return (
    <section aria-label={t('handoff.name')} className="min-w-0">
      {error ? (
        <p role="alert" className="px-4 py-3 text-sm text-muted-foreground">
          {error}
        </p>
      ) : null}
      <ul className="*:min-h-48 lg:*:min-h-40">
        {items.map((item) => {
          const busy = loading.includes(item.reference)
          const unresolved = item.status === 'outcome-unknown' || unknown.includes(item.reference)
          const completed = item.status === 'submitted'
          const correction =
            item.status === 'selection-invalid' && item.field && !unresolved
              ? t(`handoff.${item.field}Unavailable`)
              : null
          const submittedRow = completed ? renderSubmitted?.(item) : null
          if (submittedRow) return <Fragment key={item.reference}>{submittedRow}</Fragment>
          const clinic = item.clinicName || t('handoff.unknownClinic')
          const label = busy
            ? t('handoff.checkingDelivery')
            : completed
              ? t('handoff.sent')
              : unresolved
                ? t('handoff.unknown')
                : item.status === 'sign-in-required'
                  ? t('handoff.signInRequired')
                  : t('handoff.notSent')
          return (
            <li
              key={item.reference}
              className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-3 border-b border-border/70 px-4 py-5 sm:grid-cols-[4.25rem_minmax(0,1fr)]"
            >
              <span
                aria-hidden="true"
                className="flex size-15 shrink-0 items-center justify-center rounded-full border border-border bg-card text-sm font-bold text-secondary sm:size-17"
              >
                {clinic
                  .split(/\s+/u)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join('')
                  .toUpperCase()}
              </span>
              <div className="min-w-0 space-y-2">
                <p className="truncate font-semibold text-foreground">{clinic}</p>
                <p role={completed ? undefined : 'status'} aria-atomic="true" className="text-sm text-muted-foreground">
                  <span className="sr-only">{t('handoff.statusLabel', { clinic })}</span>
                  {label}
                </p>
                {!completed ? (
                  <p className="text-xs text-muted-foreground">
                    {t.rich('handoff.expiresAt', {
                      date: formatter.format(new Date(item.expiresAt)),
                      deadline: (text) => <time dateTime={item.expiresAt}>{text}</time>,
                    })}
                  </p>
                ) : null}
                {errors?.[item.reference] && !unresolved ? (
                  <p role="alert" className="text-sm text-muted-foreground">
                    {errors[item.reference]}
                  </p>
                ) : null}
                {correction ? (
                  <p className="text-sm text-secondary" role="status">
                    {correction}
                  </p>
                ) : completed && item.inquiryId ? (
                  <UiLink
                    appearance="inline"
                    className={actionLinkClassName}
                    href={inquiryHref?.(item.inquiryId) ?? patientInquiriesPath(locale, item.inquiryId)}
                  >
                    {t('handoff.view')}
                  </UiLink>
                ) : unresolved ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    className="min-h-11 px-0 text-primary"
                    onClick={() => onCheckStatus?.(item.reference)}
                  >
                    {busy ? t('handoff.checking') : t('handoff.check')}
                  </Button>
                ) : item.status === 'sign-in-required' ? (
                  signInHref ? (
                    <UiLink appearance="inline" className={actionLinkClassName} href={signInHref}>
                      {t('handoff.signIn')}
                    </UiLink>
                  ) : null
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    className="min-h-11 px-0 text-primary"
                    onClick={() => onRetry(item.reference)}
                  >
                    {busy ? t('handoff.sending') : t('handoff.retry')}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
