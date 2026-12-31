'use client'

import { useTranslations } from 'next-intl'
import Link from '@/components/molecules/Link/NavigationLink'
import type { ComponentProps, Ref } from 'react'

import { Heading } from '@/components/atoms/Heading'
import { Button } from '@/components/atoms/button'
import { PatientInquiryConversation } from '@/components/organisms/PatientInquiryConversation/Component'
import { PatientInquiryQueue } from '@/components/organisms/PatientInquiryQueue/Component'
import type {
  InquiryAppealFormValues,
  InquiryReportFormValues,
  InquiryReportTarget,
} from '@/components/molecules/InquiryModerationDialog/Component'
import type { PatientInquiriesState } from '@/features/patientInquiries/model'
import type { PatientInquiryDetailView } from '@/features/patientInquiries/viewModel'

import type { UiCopyLocale } from '@/i18n/requestLocale'
import { cn } from '@/utilities/ui'

export type PatientInquiriesPageActions = {
  clearFailedMessage: () => void
  goBack: () => void
  loadMore: () => void
  retryDetail: () => void
  retryQueue: () => void
  retrySend: () => void
  selectFilter: PatientInquiryQueueProps['onFilterChange']
  selectInquiry: PatientInquiryQueueProps['onSelect']
  selectFile: (file?: File) => void
  sendMessage: () => void
  submitAppeal: (caseId: string, values: InquiryAppealFormValues) => Promise<{ error?: string; ok: boolean }>
  submitReport: (
    target: InquiryReportTarget,
    values: InquiryReportFormValues,
  ) => Promise<{ error?: string; ok: boolean }>
  updateMessage: (text: string) => void
}

type PatientInquiryQueueProps = ComponentProps<typeof PatientInquiryQueue>

type PatientInquiriesPageProps = {
  actions: PatientInquiriesPageActions
  inboxRef?: Ref<HTMLDivElement>
  queueRef?: Ref<HTMLDivElement>
  detailView?: PatientInquiryDetailView
  locale?: UiCopyLocale
  loginHref: string
  inquiryHref?: (inquiryId?: string) => string
  mode: 'detail' | 'index'
  now?: Date
  state: PatientInquiriesState
  preparations?: PatientInquiryQueueProps['preparations']
}

function focusSessionHeading(heading: HTMLHeadingElement | null) {
  heading?.focus()
}

export function PatientInquiriesPage({
  actions,
  inboxRef,
  queueRef,
  detailView,
  locale = 'en',
  loginHref,
  inquiryHref,
  mode,
  now,
  state,
  preparations,
}: PatientInquiriesPageProps) {
  const t = useTranslations('website.inquiry')
  const accessibleFeatureColors = '[--destructive:#b91c1c] [--muted-foreground:#666666] [--success:196_70%_28%]'

  if (state.sessionEnded) {
    return (
      <div className={cn(accessibleFeatureColors, 'bg-site-section px-4 py-10 sm:px-6 lg:py-14')}>
        <section
          aria-live="assertive"
          className="mx-auto flex min-h-[32rem] max-w-2xl flex-col items-center justify-center rounded-xl border border-border bg-card px-6 text-center shadow-xs"
        >
          <Heading
            ref={focusSessionHeading}
            as="h1"
            align="center"
            size="h2"
            className="text-3xl text-secondary"
            tabIndex={-1}
          >
            {t('inbox.session.title')}
          </Heading>
          <p className="mt-3 text-muted-foreground">{t('inbox.session.description')}</p>
          <Button asChild className="mt-7 min-w-52">
            <Link href={loginHref}>{t('inbox.session.signIn')}</Link>
          </Button>
        </section>
      </div>
    )
  }

  const hasDetail = Boolean(state.selectedInquiryId) || mode === 'detail'
  const hasSelectableInquiry =
    state.queue.status === 'ready' && Boolean(state.queue.data?.items.length || state.queue.data?.nextCursor)
  const splitView = hasDetail || hasSelectableInquiry

  return (
    <div ref={inboxRef} className={cn(accessibleFeatureColors, 'bg-site-section px-4 py-8 sm:px-6 lg:py-10')}>
      <div className="mx-auto max-w-[90rem]">
        {mode === 'detail' ? (
          <Heading as="h1" align="left" className="sr-only lg:hidden" size="h1">
            {t('inbox.metadata.index.title')}
          </Heading>
        ) : null}
        <div className={cn('mb-6', mode === 'detail' && 'hidden lg:block')}>
          <p className="text-sm font-semibold text-primary sm:text-base">{t('inbox.account')}</p>
          <Heading as="h1" align="left" className="mt-2 text-3xl text-secondary" size="h3">
            {t('inbox.metadata.index.title')}
          </Heading>
        </div>

        <div
          className={cn(
            splitView ? 'lg:grid lg:grid-cols-[28rem_minmax(0,1fr)] lg:items-start lg:gap-7' : 'max-w-2xl',
            !splitView && Boolean(preparations?.items.length) && 'lg:min-h-[34rem] lg:max-w-md',
          )}
        >
          <div ref={queueRef} className={cn(mode === 'detail' && 'hidden lg:block')}>
            <PatientInquiryQueue
              inquiryHref={inquiryHref}
              locale={locale}
              data={state.queue.data}
              error={state.queue.error}
              filter={state.filter}
              loadMoreError={state.queue.loadMoreError}
              loadingMore={Boolean(state.queue.loadingMore)}
              now={now}
              onFilterChange={actions.selectFilter}
              onLoadMore={actions.loadMore}
              onRetry={actions.retryQueue}
              onSelect={actions.selectInquiry}
              refreshError={state.queue.refreshError}
              selectedInquiryId={state.selectedInquiryId}
              status={state.queue.status}
              preparations={preparations}
            />
          </div>

          {splitView ? (
            <div className={cn(mode === 'index' && 'hidden lg:block')}>
              {hasDetail ? (
                <PatientInquiryConversation
                  inquiryHref={inquiryHref}
                  locale={locale}
                  composer={state.composer}
                  detail={detailView}
                  error={state.detail.error}
                  onBack={actions.goBack}
                  onClearFailed={actions.clearFailedMessage}
                  onFileChange={actions.selectFile}
                  onRetry={actions.retryDetail}
                  onRetrySend={actions.retrySend}
                  onSend={actions.sendMessage}
                  onSubmitAppeal={actions.submitAppeal}
                  onSubmitReport={actions.submitReport}
                  onTextChange={actions.updateMessage}
                  now={now}
                  status={state.detail.status}
                />
              ) : (
                <section className="flex min-h-[34rem] items-center justify-center rounded-xl border border-border bg-card px-8 text-center text-muted-foreground shadow-xs">
                  {t('inbox.queue.select')}
                </section>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
