'use client'

import { useTranslations } from 'next-intl'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Download,
  Ellipsis,
  Flag,
  File,
  FileImage,
  LoaderCircle,
  LockKeyhole,
  Paperclip,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import Link from '@/components/molecules/Link/NavigationLink'
import * as React from 'react'

import { Heading } from '@/components/atoms/Heading'
import { Button } from '@/components/atoms/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/atoms/dropdown-menu'
import { Textarea } from '@/components/atoms/textarea'
import {
  InquiryAppealDialog,
  InquiryReportDialog,
  inquiryModerationCategoryLabel,
  type InquiryAppealFormValues,
  type InquiryReportFormValues,
  type InquiryReportTarget,
} from '@/components/molecules/InquiryModerationDialog/Component'
import type { InquiryTranslator } from '@/features/uiCopy/inquiry'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import {
  patientInquiryClinicName,
  patientInquiryInterestLabel,
  requestOptionLabel,
} from '@/features/patientInquiries/copy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { PatientInquiryComposerState } from '@/features/patientInquiries/model'
import type { PatientInquiryDetailView, PatientInquiryTimelineItemView } from '@/features/patientInquiries/viewModel'
import { cn } from '@/utilities/ui'

type PatientInquiryConversationProps = {
  composer: PatientInquiryComposerState
  detail?: PatientInquiryDetailView
  error?: string
  inquiryHref?: (inquiryId?: string) => string
  locale?: UiCopyLocale
  now?: Date
  onBack: () => void
  onClearFailed: () => void
  onFileChange: (file?: File) => void
  onRetry: () => void
  onRetrySend: () => void
  onSend: () => void
  onSubmitAppeal: (caseId: string, values: InquiryAppealFormValues) => Promise<{ error?: string; ok: boolean }>
  onSubmitReport: (
    target: InquiryReportTarget,
    values: InquiryReportFormValues,
  ) => Promise<{ error?: string; ok: boolean }>
  onTextChange: (text: string) => void
  status: 'error' | 'idle' | 'loading' | 'ready'
}

const getInitials = (name: string): string =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'CL'

const formatTime = (value: string, locale: UiCopyLocale): string =>
  new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(value),
  )

const formatDay = (value: string, now: Date, locale: UiCopyLocale, t: InquiryTranslator): string => {
  const date = new Date(value)
  if (date.toDateString() === now.toDateString()) return t('inbox.date.today')
  return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'long' }).format(date)
}

const formatBytes = (bytes: number, locale: UiCopyLocale): string =>
  bytes >= 1024 * 1024
    ? `${new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`

const openingDelimiters = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
])

const trimLinkPunctuation = (candidate: string): string => {
  const delimiters = new Map<string, number>()
  for (const delimiter of candidate.match(/[()[\]{}]/gu) ?? []) {
    delimiters.set(delimiter, (delimiters.get(delimiter) ?? 0) + 1)
  }

  let end = candidate.length
  while (end > 0) {
    const last = candidate.charAt(end - 1)
    const opening = openingDelimiters.get(last)
    if (opening) {
      const closingCount = delimiters.get(last) ?? 0
      if (closingCount <= (delimiters.get(opening) ?? 0)) break
      delimiters.set(last, closingCount - 1)
    } else if (!'.,;:!?»”’'.includes(last)) {
      break
    }
    end -= 1
  }
  return candidate.slice(0, end)
}

const plainTextLineWithLinks = (line: string, lineIndex: number): React.ReactNode[] => {
  const parts = line.split(/(https?:\/\/[^\s<>"]+)/gu)
  const isStandaloneLink = parts.length === 3 && !parts[0]?.trim() && !parts[2]?.trim()

  return parts.map((part, index) => {
    if (!part.startsWith('http://') && !part.startsWith('https://')) return part
    const isAngleDelimited = parts[index - 1]?.endsWith('<') && parts[index + 1]?.startsWith('>')
    const linkText = isStandaloneLink || isAngleDelimited ? part : trimLinkPunctuation(part)
    try {
      const url = new URL(linkText)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return part
      return (
        <React.Fragment key={`${lineIndex}-${index}`}>
          <a
            className="font-medium text-primary underline decoration-primary/40 underline-offset-2 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-hidden"
            href={url.href}
            rel="noreferrer noopener"
            target="_blank"
          >
            {linkText}
          </a>
          {part.slice(linkText.length)}
        </React.Fragment>
      )
    } catch {
      return part
    }
  })
}

const plainTextWithLinks = (text: string): React.ReactNode[] =>
  text.split(/(\r\n|[\r\n\u2028\u2029])/u).flatMap(plainTextLineWithLinks)

const Attachment = ({
  locale,
  item,
  onAppeal,
  onReport,
  reportTarget,
}: {
  locale: UiCopyLocale
  item: PatientInquiryTimelineItemView
  onAppeal: (caseId: string) => void
  onReport: (target: InquiryReportTarget, returnFocusElement?: HTMLElement | null) => void
  reportTarget?: InquiryReportTarget
}) => {
  const t = useTranslations('website.inquiry')
  const reportTriggerRef = React.useRef<HTMLButtonElement>(null)
  if (item.kind !== 'external-message') return null
  if (item.attachmentState === 'hard-deleted') {
    return (
      <div
        data-attachment-state={item.attachmentState}
        className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-3 text-sm text-muted-foreground"
      >
        <p className="inline-flex items-center gap-2 font-medium">
          <Trash2 className="size-4" aria-hidden="true" /> {t('inbox.moderation.status.attachmentDeleted')}
        </p>
      </div>
    )
  }
  if (item.attachmentState === 'restricted') {
    return (
      <div
        data-attachment-state={item.attachmentState}
        className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-3 text-sm"
      >
        <p className="inline-flex items-center gap-2 font-medium text-muted-foreground">
          <LockKeyhole className="size-4" aria-hidden="true" /> {t('inbox.moderation.status.attachmentUnavailable')}
        </p>
        {item.attachmentModeration?.isCurrentActorAffected ? (
          <div className="mt-2 text-xs leading-5 text-muted-foreground">
            <p>
              {t('inbox.moderation.status.attachmentRestricted', {
                category: inquiryModerationCategoryLabel(t, item.attachmentModeration.category),
              })}
            </p>
            {item.attachmentModeration.appeal?.state === 'available' ? (
              <Button
                type="button"
                size="sm"
                variant="link"
                className="min-h-11 px-0"
                onClick={() => onAppeal(item.attachmentModeration?.appeal?.caseId ?? '')}
              >
                {t('inbox.moderation.action.appeal')}
              </Button>
            ) : item.attachmentModeration.appeal?.state === 'submitted' ? (
              <p>{t('inbox.moderation.appeal.confirmation')}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }
  if (item.kind !== 'external-message' || !item.attachment) return null
  const Icon = item.attachment.mimeType === 'application/pdf' ? File : FileImage
  return (
    <div className="mt-3 rounded-lg border border-border bg-card p-2 sm:px-3">
      <p className="text-sm leading-5 font-medium wrap-anywhere text-foreground">{item.attachment.fileName}</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-1">
        <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {formatBytes(item.attachment.sizeBytes, locale)}
        </span>
        {item.attachmentDownloadHref || reportTarget ? (
          <div className="ml-auto flex flex-wrap items-center justify-end">
            {item.attachmentDownloadHref ? (
              <a
                className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-hidden"
                href={item.attachmentDownloadHref}
                aria-label={t('inbox.attachment.download', { name: item.attachment.fileName })}
              >
                <Download className="size-5" aria-hidden="true" />
              </a>
            ) : null}
            {reportTarget ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={reportTriggerRef}
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-11"
                    aria-label={t('inbox.attachment.actions', { name: item.attachment.fileName })}
                  >
                    <Ellipsis className="size-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => onReport(reportTarget, reportTriggerRef.current)}>
                    <Flag aria-hidden="true" /> {t('inbox.moderation.action.reportAttachment')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

const MessageActions = ({
  locale,
  item,
  onReport,
  target,
}: {
  locale: UiCopyLocale
  item: PatientInquiryTimelineItemView
  onReport: (target: InquiryReportTarget, returnFocusElement?: HTMLElement | null) => void
  target: InquiryReportTarget
}) => {
  const t = useTranslations('website.inquiry')
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          size="icon"
          variant="ghost"
          className="size-11"
          aria-label={t('inbox.conversation.messageActions', { time: formatTime(item.createdAt, locale) })}
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onReport(target, triggerRef.current)}>
          <Flag aria-hidden="true" /> {t('inbox.moderation.action.reportMessage')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const Timeline = ({
  locale,
  detail,
  firstUnreadId,
  now,
  onAppeal,
  onReport,
}: {
  locale: UiCopyLocale
  detail: PatientInquiryDetailView
  firstUnreadId?: string
  now: Date
  onAppeal: (caseId: string) => void
  onReport: (target: InquiryReportTarget, returnFocusElement?: HTMLElement | null) => void
}) => {
  const t = useTranslations('website.inquiry')
  const clinicName = patientInquiryClinicName(t, detail)
  const visibleTimeline = detail.timeline.filter((item) => item.kind !== 'internal-note')
  let lastDay = ''
  return (
    <ol aria-label={t('inbox.conversation.messages')} className="space-y-5 px-4 py-6 sm:px-6 lg:px-7">
      {visibleTimeline.map((item) => {
        const day = new Date(item.createdAt).toDateString()
        const showDay = day !== lastDay
        lastDay = day
        if (item.kind === 'system-event') {
          return (
            <li key={item.id}>
              {showDay ? (
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  {formatDay(item.createdAt, now, locale, t)}
                  <span className="h-px flex-1 bg-border" />
                </div>
              ) : null}
              <p data-inquiry-event={item.event} className="text-center text-sm text-muted-foreground" role="status">
                {item.event === 'reopened'
                  ? t('inbox.conversation.reopened')
                  : item.event === 'moderation-restricted'
                    ? t('inbox.moderation.status.timelineRestricted')
                    : item.event === 'moderation-restored'
                      ? t('inbox.moderation.status.timelineRestored')
                      : t('inbox.conversation.statusChanged')}
              </p>
            </li>
          )
        }
        if (item.kind !== 'external-message') return null
        const hardDeleted = item.contentState === 'hard-deleted'
        const current = !hardDeleted && item.actor.isCurrentActor
        return (
          <li
            key={item.id}
            data-first-unread={item.id === firstUnreadId ? 'true' : undefined}
            data-message-id={item.id}
          >
            {showDay ? (
              <div className="flex items-center gap-4 text-sm text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                {formatDay(item.createdAt, now, locale, t)}
                <span className="h-px flex-1 bg-border" />
              </div>
            ) : null}
            <article
              data-content-state={item.contentState}
              aria-label={t(
                hardDeleted
                  ? 'inbox.conversation.deletedAt'
                  : current
                    ? 'inbox.conversation.patientAt'
                    : 'inbox.conversation.clinicAt',
                { time: formatTime(item.createdAt, locale) },
              )}
              className={cn('flex gap-3', (current || hardDeleted) && 'justify-end')}
            >
              {!current && !hardDeleted ? (
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-bold"
                >
                  {getInitials(clinicName)}
                </span>
              ) : null}
              <div
                className={cn(
                  'min-w-0',
                  current || hardDeleted
                    ? 'ml-auto max-w-[88%] sm:max-w-[75%]'
                    : 'max-w-[calc(100%-3.25rem)] flex-1 sm:max-w-[75%]',
                )}
              >
                <div
                  className={cn(
                    'mb-2 flex items-center gap-6 text-sm',
                    hardDeleted ? 'justify-end' : 'justify-between',
                  )}
                >
                  {!hardDeleted ? (
                    <strong>{current ? t('inbox.conversation.you') : t('inbox.conversation.clinic')}</strong>
                  ) : null}
                  <span className="inline-flex items-center gap-2">
                    <time className="text-muted-foreground" dateTime={item.createdAt}>
                      {formatTime(item.createdAt, locale)}
                    </time>
                    {!current && item.contentState !== 'restricted' && item.contentState !== 'hard-deleted' ? (
                      <MessageActions
                        locale={locale}
                        item={item}
                        onReport={onReport}
                        target={{
                          inquiryId: detail.id,
                          preview: item.text ?? t('inbox.moderation.report.messagePreview'),
                          targetId: item.id,
                          targetType: 'message',
                        }}
                      />
                    ) : null}
                  </span>
                </div>
                <div
                  className={cn(
                    'rounded-xl border px-4 py-3 text-[0.95rem] leading-7 [overflow-wrap:anywhere]',
                    current ? 'border-primary/25 bg-primary/5' : 'border-border bg-muted/35',
                  )}
                >
                  {item.contentState === 'hard-deleted' ? (
                    <p className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <Trash2 className="size-4" aria-hidden="true" /> {t('inbox.conversation.deleted')}
                    </p>
                  ) : item.contentState === 'restricted' ? (
                    <div className="text-sm text-muted-foreground">
                      <p className="inline-flex items-center gap-2 font-medium">
                        <LockKeyhole className="size-4" aria-hidden="true" />{' '}
                        {t('inbox.moderation.status.messageUnavailable')}
                      </p>
                      {item.moderation?.isCurrentActorAffected ? (
                        <div className="mt-2 text-xs leading-5">
                          <p>
                            {t('inbox.moderation.status.messageRestricted', {
                              category: inquiryModerationCategoryLabel(t, item.moderation.category),
                            })}
                          </p>
                          {item.moderation.appeal?.state === 'available' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="link"
                              className="min-h-11 px-0"
                              onClick={() => onAppeal(item.moderation?.appeal?.caseId ?? '')}
                            >
                              {t('inbox.moderation.action.appeal')}
                            </Button>
                          ) : item.moderation.appeal?.state === 'submitted' ? (
                            <p>{t('inbox.moderation.appeal.confirmation')}</p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : item.text ? (
                    <p className="whitespace-pre-wrap">{plainTextWithLinks(item.text)}</p>
                  ) : null}
                  <Attachment
                    locale={locale}
                    item={item}
                    onAppeal={onAppeal}
                    onReport={onReport}
                    reportTarget={
                      !current && item.attachment
                        ? {
                            inquiryId: detail.id,
                            preview: item.attachment.fileName,
                            targetId: item.attachment.id,
                            targetType: 'attachment',
                          }
                        : undefined
                    }
                  />
                </div>
              </div>
            </article>
          </li>
        )
      })}
    </ol>
  )
}

export function PatientInquiryConversation({
  inquiryHref,
  composer,
  detail,
  error,
  locale = 'en',
  now = new Date(),
  onBack,
  onClearFailed,
  onFileChange,
  onRetry,
  onRetrySend,
  onSend,
  onSubmitAppeal,
  onSubmitReport,
  onTextChange,
  status,
}: PatientInquiryConversationProps) {
  const t = useTranslations('website.inquiry')
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const messageInputRef = React.useRef<HTMLTextAreaElement>(null)
  const restoreMessageFocusRef = React.useRef(false)
  const composerFocusedRef = React.useRef(false)
  const fileErrorId = React.useId()
  const sendErrorId = React.useId()
  const reportReturnFocusRef = React.useRef<HTMLElement>(null)
  const [reportTarget, setReportTarget] = React.useState<InquiryReportTarget>()
  const [appealCaseId, setAppealCaseId] = React.useState<string>()
  const openReport = React.useCallback((target: InquiryReportTarget, returnFocusElement?: HTMLElement | null) => {
    reportReturnFocusRef.current = returnFocusElement ?? null
    setReportTarget(target)
  }, [])
  const conversationHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const restrictionHeadingRef = React.useRef<HTMLHeadingElement>(null)
  const timelineRef = React.useRef<HTMLDivElement>(null)
  const previousDetailRef = React.useRef<{ id?: string; length: number }>({ length: 0 })
  const pendingUnreadRef = React.useRef<{ inquiryId: string; messageId?: string }>(undefined)
  const previousSendStatusRef = React.useRef(composer.sendStatus)
  const [announcement, setAnnouncement] = React.useState('')
  const [hasNewMessages, setHasNewMessages] = React.useState(false)
  const replyAllowed = detail?.lifecycle === 'open' && detail.actions.canReply

  const firstUnreadId = React.useMemo(() => {
    if (!detail?.unread.count) return undefined
    const clinicMessages = detail.timeline.filter(
      (item) => item.kind === 'external-message' && !item.actor.isCurrentActor,
    )
    return clinicMessages.slice(-detail.unread.count)[0]?.id
  }, [detail])

  const scrollTimelineToEnd = React.useCallback(() => {
    const timeline = timelineRef.current
    if (!timeline) return
    if (typeof timeline.scrollTo === 'function') timeline.scrollTo({ behavior: 'smooth', top: timeline.scrollHeight })
    else timeline.scrollTop = timeline.scrollHeight
    setHasNewMessages(false)
  }, [])

  const attachFileInput = React.useCallback(
    (input: HTMLInputElement | null) => {
      fileInputRef.current = input
      if (input && !composer.file) input.value = ''
    },
    [composer.file],
  )

  const focusConversationError = React.useCallback((heading: HTMLHeadingElement | null) => heading?.focus(), [])
  const attachConversationHeading = React.useCallback(
    (heading: HTMLHeadingElement | null) => {
      conversationHeadingRef.current = heading
      if (!heading || replyAllowed || !composerFocusedRef.current) return
      composerFocusedRef.current = false
      if (document.activeElement === document.body) heading.focus()
    },
    [replyAllowed],
  )

  const attachReplyInput = React.useCallback(
    (input: HTMLTextAreaElement | null) => {
      messageInputRef.current = input
      if (!input) return
      const previous = previousSendStatusRef.current
      previousSendStatusRef.current = composer.sendStatus
      if (restoreMessageFocusRef.current && composer.sendStatus !== 'sending' && composer.sendStatus !== 'uploading') {
        restoreMessageFocusRef.current = false
        if (document.activeElement === document.body) input.focus()
      }
      if ((previous === 'sending' || previous === 'uploading') && composer.sendStatus === 'idle' && !composer.error) {
        setAnnouncement(t('inbox.conversation.sent'))
      } else if (composer.sendStatus === 'uploading') {
        setAnnouncement(t('inbox.attachment.uploadingAnnouncement'))
      }
    },
    [composer.error, composer.sendStatus, t],
  )

  const positionTimeline = React.useCallback(
    (timeline: HTMLDivElement | null) => {
      timelineRef.current = timeline
      if (!detail || status !== 'ready' || !timeline) return
      const previous = previousDetailRef.current
      const changedInquiry = previous.id !== detail.id
      const added = !changedInquiry && detail.timeline.length > previous.length
      const lastItem = detail.timeline.at(-1)
      const patientSent = lastItem?.kind === 'external-message' && lastItem.actor.isCurrentActor
      const nearEnd = timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 72
      if (changedInquiry) {
        if (pendingUnreadRef.current?.inquiryId !== detail.id) {
          pendingUnreadRef.current = { inquiryId: detail.id, messageId: firstUnreadId }
        } else {
          pendingUnreadRef.current.messageId ??= firstUnreadId
        }
      }

      const frame = window.requestAnimationFrame(() => {
        if (timelineRef.current !== timeline) return
        previousDetailRef.current = { id: detail.id, length: detail.timeline.length }
        if (changedInquiry) {
          const messageId = pendingUnreadRef.current?.messageId
          pendingUnreadRef.current = undefined
          const unread = messageId
            ? Array.from(timeline.querySelectorAll<HTMLElement>('[data-message-id]')).find(
                (message) => message.dataset.messageId === messageId,
              )
            : undefined
          if (unread && typeof unread.scrollIntoView === 'function') unread.scrollIntoView({ block: 'start' })
          else timeline.scrollTop = timeline.scrollHeight
          setHasNewMessages(false)
        } else if (added && (patientSent || nearEnd)) {
          scrollTimelineToEnd()
        } else if (added) {
          setHasNewMessages(true)
          setAnnouncement(t('inbox.conversation.received'))
        }
      })
      return () => {
        timelineRef.current = null
        window.cancelAnimationFrame(frame)
      }
    },
    [detail, firstUnreadId, scrollTimelineToEnd, status, t],
  )

  if (status === 'loading' || status === 'idle') {
    return (
      <section
        aria-label={t('inbox.conversation.loading')}
        aria-busy="true"
        className="min-h-[34rem] animate-pulse rounded-xl border border-border bg-card p-6"
      >
        <div className="h-20 rounded-[4px] bg-muted" />
        <div className="mt-12 h-24 w-3/5 rounded-[4px] bg-muted" />
        <div className="mt-8 ml-auto h-20 w-1/2 rounded-[4px] bg-muted" />
      </section>
    )
  }

  if (status === 'error' || !detail) {
    return (
      <section className="flex min-h-[34rem] flex-col items-center justify-center rounded-xl border border-border bg-card px-6 text-center">
        <AlertCircle className="mb-4 size-12 text-destructive" aria-hidden="true" />
        <Heading
          ref={focusConversationError}
          as="h2"
          align="center"
          size="h5"
          className="text-xl text-secondary"
          tabIndex={-1}
        >
          {t('inbox.conversation.loadError')}
        </Heading>
        <p className="mt-2 text-muted-foreground">{error ?? t('inbox.error.connection')}</p>
        <Button className="mt-6 min-h-11" onClick={onRetry}>
          {t('inbox.tryAgain')}
        </Button>
      </section>
    )
  }

  const clinicName = patientInquiryClinicName(t, detail)
  const conversationLabel =
    detail.clinic.id === null ? clinicName : t('inbox.conversation.withClinic', { name: clinicName })
  const closed = detail.lifecycle === 'closed'
  const busy = composer.sendStatus === 'sending' || composer.sendStatus === 'uploading'
  const hasSendError = composer.sendStatus === 'ambiguous' || composer.sendStatus === 'error'
  const canSend = !busy && !composer.fileError && Boolean(composer.text.trim() || composer.file)
  const attachmentButton = (
    <Button
      type="button"
      size="icon"
      variant="outline"
      className={cn(
        'size-12 rounded-lg',
        hasSendError
          ? 'col-start-2 row-start-2 max-sm:col-start-1 max-sm:row-start-3'
          : 'max-[400px]:col-start-1 max-[400px]:row-start-2',
      )}
      aria-label={t('inbox.attachment.add')}
      aria-describedby={composer.fileError ? fileErrorId : undefined}
      disabled={busy}
      onClick={() => fileInputRef.current?.click()}
    >
      <Paperclip className="size-5" aria-hidden="true" />
    </Button>
  )
  const sendButton = (
    <Button
      type="button"
      className={cn(
        'h-12 min-w-20',
        hasSendError
          ? 'col-start-3 row-start-2 max-sm:col-start-2 max-sm:row-start-3 max-sm:justify-self-end'
          : 'max-[400px]:col-start-2 max-[400px]:row-start-2 max-[400px]:justify-self-end',
      )}
      disabled={!canSend}
      variant={hasSendError ? 'outline' : 'default'}
      onClick={onSend}
    >
      {busy ? t('inbox.conversation.sending') : t('inbox.conversation.send')}
    </Button>
  )
  const restriction =
    detail.moderation?.identity.state === 'messaging-suspended'
      ? detail.moderation.identity
      : detail.moderation?.conversation.state === 'restricted'
        ? detail.moderation.conversation
        : undefined

  return (
    <section
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card shadow-xs lg:min-h-[34rem]"
      aria-label={conversationLabel}
    >
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <header className="grid shrink-0 grid-cols-[2rem_minmax(0,1fr)_2.75rem] items-start gap-x-2 border-b border-border px-4 py-2 sm:grid-cols-[2.75rem_2rem_minmax(0,1fr)_2.75rem] sm:gap-x-3 sm:px-6 sm:py-3 lg:grid-cols-[2rem_minmax(0,1fr)_2.75rem]">
        <Link
          href={inquiryHref?.() ?? patientInquiriesPath(locale)}
          className="col-start-1 row-start-1 inline-flex size-11 items-center justify-center rounded-lg text-primary focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-hidden lg:hidden"
          onClick={onBack}
          aria-label={t('inbox.conversation.back')}
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </Link>
        <span
          aria-hidden="true"
          className="col-start-1 row-start-2 flex size-8 items-center justify-center rounded-full border border-border bg-card text-xs font-bold text-secondary sm:col-start-2 sm:row-start-1 lg:col-start-1"
        >
          {getInitials(clinicName)}
        </span>
        <div className="col-span-2 col-start-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-3 sm:row-start-1 lg:col-start-2">
          <Heading
            ref={attachConversationHeading}
            as="h2"
            align="left"
            className="text-lg leading-6 wrap-anywhere text-foreground"
            data-patient-inquiry-detail-focus
            size="h5"
            tabIndex={-1}
          >
            {clinicName}
          </Heading>
          {detail.originalRequest.contentState !== 'hard-deleted' ? (
            <p className="mt-0.5 text-sm leading-5 wrap-anywhere text-muted-foreground">
              {patientInquiryInterestLabel(t, locale, detail)}
            </p>
          ) : null}
          <span className="mt-1 flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex rounded-md px-2 py-1 text-xs font-semibold',
                closed ? 'bg-muted text-muted-foreground' : 'bg-success/10 text-success',
              )}
            >
              {closed ? t('inbox.status.closed') : t('inbox.status.open')}
            </span>
            {detail.moderation?.conversation.state === 'restricted' ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-warning/15 px-2 py-1 text-xs font-semibold text-foreground">
                <LockKeyhole className="size-3.5" aria-hidden="true" /> {t('inbox.moderation.status.restricted')}
              </span>
            ) : null}
          </span>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="col-start-3 row-start-1 size-11 sm:col-start-4 lg:col-start-3"
          aria-label={t('inbox.moderation.action.reportConversation')}
          onClick={(event) =>
            openReport(
              {
                inquiryId: detail.id,
                preview: conversationLabel,
                targetId: detail.binding.kind === 'patient' ? detail.binding.conversationId : detail.id,
                targetType: 'conversation',
              },
              event.currentTarget,
            )
          }
        >
          <Flag className="size-5" aria-hidden="true" />
        </Button>
      </header>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-destructive/5 px-5 py-3 text-sm text-destructive sm:px-7">
          <p role="alert" className="min-w-0 wrap-anywhere">
            {error}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={(event) => {
              if (event.detail === 0) conversationHeadingRef.current?.focus()
              onRetry()
            }}
          >
            {t('inbox.retry')}
          </Button>
        </div>
      ) : null}

      {restriction ? (
        <div
          data-restriction-notice={restriction.isCurrentActorAffected ? 'self' : 'other'}
          className="shrink-0 border-b border-warning/30 bg-warning/10 px-5 py-4 sm:px-7"
          role="status"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="text-sm leading-6">
              <Heading
                ref={restrictionHeadingRef}
                as="h3"
                align="left"
                size="h6"
                className="text-sm font-semibold text-foreground"
                tabIndex={-1}
              >
                {detail.moderation?.identity.state === 'messaging-suspended'
                  ? t('inbox.moderation.status.identitySuspended')
                  : t('inbox.moderation.status.conversationRestricted')}
              </Heading>
              <p className="text-muted-foreground">
                {restriction.isCurrentActorAffected
                  ? t('inbox.moderation.status.currentActorRestricted', {
                      category: inquiryModerationCategoryLabel(t, restriction.category),
                    })
                  : t('inbox.moderation.status.otherActorRestricted')}
              </p>
              {restriction.isCurrentActorAffected && restriction.effectiveUntil ? (
                <p className="text-muted-foreground">
                  {t('inbox.moderation.status.until', {
                    date: new Date(restriction.effectiveUntil).toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB'),
                  })}
                </p>
              ) : null}
              {restriction.isCurrentActorAffected && restriction.appeal?.state === 'available' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="min-h-11 px-0"
                  onClick={() => setAppealCaseId(restriction.appeal?.caseId)}
                >
                  {t('inbox.moderation.action.appeal')}
                </Button>
              ) : restriction.isCurrentActorAffected && restriction.appeal?.state === 'submitted' ? (
                <p data-appeal-submitted className="font-medium text-foreground">
                  {t('inbox.moderation.appeal.confirmation')}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {!detail.clinic.messagingAvailable ? (
        <div
          data-messaging-unavailable
          className="shrink-0 border-b border-border bg-muted/35 px-5 py-4 sm:px-7"
          role="status"
        >
          <div className="flex items-start gap-3">
            <Building2 className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="text-sm leading-6">
              <p className="font-semibold text-foreground">{t('inbox.conversation.clinicUnavailable')}</p>
              <p className="text-muted-foreground">{t('inbox.conversation.clinicUnavailableHelp')}</p>
            </div>
          </div>
        </div>
      ) : null}

      <details
        data-content-state={detail.originalRequest.contentState}
        className="group shrink-0 border-b border-border bg-muted/20 px-5 sm:px-7"
      >
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-hidden">
          {t('inbox.conversation.original')}
        </summary>
        <div className="pb-4">
          {detail.originalRequest.contentState === 'hard-deleted' ? (
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <ShieldAlert className="size-4" aria-hidden="true" /> {t('inbox.conversation.inquiryDeleted')}
            </p>
          ) : detail.originalRequest.message ? (
            <p className="text-sm leading-6 wrap-anywhere whitespace-pre-wrap text-foreground">
              {plainTextWithLinks(detail.originalRequest.message)}
            </p>
          ) : null}
          {detail.originalRequest.contentState !== 'hard-deleted' &&
          (detail.originalRequest.preferredContactWindow || detail.originalRequest.treatmentTimeline) ? (
            <dl className="mt-3 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
              {detail.originalRequest.preferredContactWindow ? (
                <div>
                  <dt className="font-medium text-foreground">{t('inbox.conversation.contactWindow')}</dt>
                  <dd>{requestOptionLabel(t, detail.originalRequest.preferredContactWindow)}</dd>
                </div>
              ) : null}
              {detail.originalRequest.treatmentTimeline ? (
                <div>
                  <dt className="font-medium text-foreground">{t('inbox.conversation.treatmentTimeline')}</dt>
                  <dd>{requestOptionLabel(t, detail.originalRequest.treatmentTimeline)}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
      </details>

      <div
        ref={positionTimeline}
        aria-label={t('inbox.conversation.history')}
        role="region"
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary max-lg:max-h-[max(16rem,65dvh)]"
        onScroll={(event) => {
          const target = event.currentTarget
          if (target.scrollHeight - target.scrollTop - target.clientHeight < 72) setHasNewMessages(false)
        }}
      >
        <Timeline
          locale={locale}
          detail={detail}
          firstUnreadId={firstUnreadId}
          now={now}
          onAppeal={setAppealCaseId}
          onReport={openReport}
        />
        {hasNewMessages ? (
          <Button
            type="button"
            size="sm"
            className="sticky bottom-3 left-1/2 min-h-11 -translate-x-1/2 shadow-lg"
            onClick={scrollTimelineToEnd}
          >
            {t('inbox.conversation.newMessages')}
          </Button>
        ) : null}
      </div>

      {closed ? (
        <div className="flex shrink-0 items-start gap-4 border-t border-border px-5 py-6 sm:px-7">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground">
            <LockKeyhole className="size-6" aria-hidden="true" />
          </span>
          <div>
            <Heading as="h3" align="left" size="h6" className="text-base text-foreground">
              {t('inbox.conversation.closed')}
            </Heading>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{t('inbox.conversation.closedHelp')}</p>
          </div>
        </div>
      ) : !replyAllowed ? (
        <div className="shrink-0 border-t border-border px-5 py-6 text-sm text-muted-foreground sm:px-7">
          {detail.clinic.messagingAvailable
            ? t('inbox.conversation.replyUnavailable')
            : t('inbox.conversation.readOnly')}
        </div>
      ) : (
        <div
          className="shrink-0 rounded-b-xl border-t border-border bg-card px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6"
          onFocusCapture={() => {
            composerFocusedRef.current = true
          }}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) composerFocusedRef.current = false
          }}
        >
          {composer.file || composer.fileError ? (
            <div
              className={cn(
                'mb-4 flex items-start gap-3 rounded-lg border p-3',
                composer.fileError ? 'border-destructive/40 bg-destructive/5' : 'border-border',
              )}
            >
              {composer.fileError ? (
                <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
              ) : composer.file?.type === 'application/pdf' ? (
                <File className="size-7 text-primary" aria-hidden="true" />
              ) : (
                <FileImage className="size-7 text-primary" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium wrap-anywhere">{composer.file?.name ?? t('inbox.attachment.invalid')}</p>
                {composer.file ? (
                  <p className="text-sm text-muted-foreground">{formatBytes(composer.file.size, locale)}</p>
                ) : null}
                {composer.sendStatus === 'uploading' ? (
                  <div className="mt-2 space-y-1 text-sm text-primary">
                    <p className="inline-flex items-center gap-2">
                      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                      {typeof composer.uploadProgress === 'number'
                        ? t('inbox.attachment.uploadProgress', { progress: composer.uploadProgress })
                        : t('inbox.attachment.uploading')}
                    </p>
                    <progress
                      aria-label={t('inbox.attachment.progressLabel')}
                      className="block h-2 w-full accent-primary"
                      max={100}
                      value={composer.uploadProgress}
                    />
                  </div>
                ) : null}
                {composer.fileError ? (
                  <p id={fileErrorId} role="alert" className="mt-1 text-sm text-destructive">
                    {composer.fileError}
                  </p>
                ) : null}
                <p className="mt-1 text-xs text-muted-foreground">{t('inbox.attachment.formats')}</p>
              </div>
              <button
                type="button"
                aria-label={t('inbox.attachment.remove')}
                className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                disabled={busy}
                onClick={() => onFileChange(undefined)}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <div
            className={cn(
              'grid gap-3',
              hasSendError
                ? 'grid-cols-[3rem_minmax(0,1fr)] items-center gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]'
                : 'grid-cols-[3rem_minmax(0,1fr)_auto] items-end max-[400px]:grid-cols-[3rem_minmax(0,1fr)]',
            )}
          >
            <input
              ref={attachFileInput}
              type="file"
              hidden
              aria-label={t('inbox.attachment.label')}
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={(event) => onFileChange(event.target.files?.[0])}
            />
            {hasSendError ? null : attachmentButton}
            <Textarea
              ref={attachReplyInput}
              aria-label={t('inbox.conversation.composer')}
              aria-describedby={hasSendError ? sendErrorId : undefined}
              className={cn(
                'min-h-12 resize-none rounded-lg py-3',
                hasSendError
                  ? 'col-span-full row-start-1 max-sm:min-h-16'
                  : 'max-[400px]:col-span-2 max-[400px]:row-start-1',
              )}
              maxLength={3000}
              placeholder={t('inbox.conversation.composerPlaceholder')}
              value={composer.text}
              disabled={busy}
              onChange={(event) => onTextChange(event.target.value)}
            />
            {hasSendError ? (
              <div className="col-span-full row-start-2 flex min-w-0 flex-wrap items-center justify-between gap-x-4 text-sm sm:col-span-1 sm:col-start-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <p
                    id={sendErrorId}
                    role="alert"
                    className="flex min-w-0 items-start gap-1.5 leading-5 text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 wrap-anywhere">
                      {composer.error ??
                        (composer.sendStatus === 'ambiguous'
                          ? t('inbox.error.deliveryUnconfirmed')
                          : t('inbox.error.notSent'))}
                    </span>
                  </p>
                  <Button
                    className="min-h-11 items-center px-0 font-semibold underline"
                    size="clear"
                    variant="link"
                    onClick={(event) => {
                      restoreMessageFocusRef.current =
                        event.detail === 0 && document.activeElement === event.currentTarget
                      onRetrySend()
                    }}
                    disabled={composer.sendStatus === 'ambiguous' && !composer.retryReady}
                  >
                    {t('inbox.tryAgain')}
                  </Button>
                </div>
                <Button
                  className="ml-auto min-h-11 items-center px-0 text-muted-foreground hover:text-foreground"
                  size="clear"
                  variant="link"
                  onClick={(event) => {
                    if (event.detail === 0) messageInputRef.current?.focus()
                    onClearFailed()
                  }}
                >
                  {t('inbox.conversation.discardDraft')}
                </Button>
              </div>
            ) : null}
            {hasSendError ? attachmentButton : null}
            {sendButton}
          </div>
        </div>
      )}
      <InquiryReportDialog
        open={Boolean(reportTarget)}
        returnFocusElement={reportReturnFocusRef.current}
        target={reportTarget}
        onFallbackFocus={() => conversationHeadingRef.current?.focus()}
        onOpenChange={(open) => {
          if (!open) setReportTarget(undefined)
        }}
        onSubmit={(values) =>
          reportTarget
            ? onSubmitReport(reportTarget, values)
            : Promise.resolve({ error: t('inbox.moderation.report.failed'), ok: false })
        }
      />
      <InquiryAppealDialog
        caseId={appealCaseId}
        open={Boolean(appealCaseId)}
        onFallbackFocus={() => {
          if (restrictionHeadingRef.current?.isConnected) restrictionHeadingRef.current.focus()
          else conversationHeadingRef.current?.focus()
        }}
        onOpenChange={(open) => {
          if (!open) setAppealCaseId(undefined)
        }}
        onSubmit={(values) =>
          appealCaseId
            ? onSubmitAppeal(appealCaseId, values)
            : Promise.resolve({ error: t('inbox.moderation.appeal.failed'), ok: false })
        }
      />
    </section>
  )
}
