'use client'

import { useTranslations } from 'next-intl'
import * as React from 'react'

import type {
  InquiryAppealFormValues,
  InquiryReportFormValues,
  InquiryReportTarget,
} from '@/components/molecules/InquiryModerationDialog/Component'
import { PatientInquiriesPage } from '@/components/templates/PatientInquiriesPage/Component'
import { useInquiryPreparationHandoff } from '@/features/inquiryPreparations/InquiryPreparationHandoff.client'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'
import { useLanguageSwitchRoute } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import { InquiryCopyProvider } from '@/features/uiCopy/InquiryCopyProvider.client'
import type { InquiryMessages, InquiryTranslator } from '@/features/uiCopy/inquiry'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { PatientInquiryDetailDTO, PatientInquiryQueueInput } from '@/features/inquiryCommunication/contracts'

import { PatientInquiriesApiError, createPatientInquiriesBrowserApi, type PatientInquiriesApi } from './browserGateway'
import {
  createInitialPatientInquiriesState,
  patientInquiriesReducer,
  validatePatientInquiryFile,
  type PatientInquiryFilter,
  type PatientInquiryQueueScope,
} from './model'
import type { PatientInquiryDetailView } from './viewModel'

type PatientInquiriesControllerProps = {
  api?: PatientInquiriesApi
  initialInquiryId?: string
  loginHref: string
  locale?: UiCopyLocale
  messages: InquiryMessages
  mode: 'detail' | 'index'
  pollIntervalMs?: number
  initialPreparations?: PreparationReceipt[]
  preparationError?: string
}

type QueueRequest = {
  filter: PatientInquiryFilter
  cursor?: string
  loadMoreAfterRefresh: boolean
}

const isSessionError = (error: unknown): error is PatientInquiriesApiError =>
  error instanceof PatientInquiriesApiError &&
  (error.code === 'INQUIRY_UNAUTHORIZED' ||
    error.code === 'INQUIRY_REAUTHENTICATION_REQUIRED' ||
    error.code === 'INQUIRY_ACCESS_DENIED' ||
    error.code === 'MODERATION_UNAUTHORIZED' ||
    error.code === 'MODERATION_ACCESS_DENIED')

const messageForError = (t: InquiryTranslator, error: unknown, fallback: string): string => {
  if (!(error instanceof PatientInquiriesApiError)) return fallback
  if (error.code === 'INQUIRY_NOT_FOUND' || error.code === 'MODERATION_NOT_FOUND') return t('inbox.error.unavailable')
  if (error.code === 'INQUIRY_ACCESS_DENIED') return t('inbox.error.unavailable')
  if (
    error.code === 'INQUIRY_INVALID_STATE' ||
    error.code === 'MODERATION_INVALID_STATE' ||
    error.code === 'MODERATION_CONFLICT'
  )
    return t('inbox.error.stateChanged')
  if (error.code === 'INQUIRY_RATE_LIMITED' || error.code === 'MODERATION_RATE_LIMITED') {
    return t('inbox.error.rateLimit')
  }
  if (error.code === 'INQUIRY_PAYLOAD_TOO_LARGE' || error.code === 'INQUIRY_UNSUPPORTED_MEDIA_TYPE') {
    return t('inbox.error.attachment')
  }
  return fallback
}

const createMessageKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `message-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const QUEUE_LIMIT = 25
const FOCUS_RETURN_KEY = 'patient-inquiries:focus-return'

const findInquiryRow = (inquiryId: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('[data-inquiry-id]')].find(
    (element) => element.dataset.inquiryId === inquiryId,
  )

const latestVisibleClinicActivityId = (inquiry: PatientInquiryDetailDTO): string | undefined => {
  for (let index = inquiry.timeline.length - 1; index >= 0; index -= 1) {
    const item = inquiry.timeline[index]
    if (item?.kind === 'external-message' && !item.actor.isCurrentActor) return item.id
  }
  return undefined
}

export function PatientInquiriesController({ messages, locale = 'en', ...props }: PatientInquiriesControllerProps) {
  return (
    <InquiryCopyProvider locale={locale} messages={messages}>
      <PatientInquiriesInteraction {...props} locale={locale} />
    </InquiryCopyProvider>
  )
}

function PatientInquiriesInteraction({
  api: providedApi,
  initialInquiryId,
  loginHref,
  locale = 'en',
  mode,
  pollIntervalMs = 15_000,
  initialPreparations,
  preparationError,
}: Omit<PatientInquiriesControllerProps, 'messages'>) {
  const t = useTranslations('website.inquiry')
  const {
    refresh: refreshPreparations,
    reconcileInitialPreparations,
    ...preparations
  } = useInquiryPreparationHandoff({
    initialItems: initialPreparations,
    initialError: preparationError,
    locale,
  })
  const api = React.useMemo(() => providedApi ?? createPatientInquiriesBrowserApi(), [providedApi])
  const [state, dispatch] = React.useReducer(
    patientInquiriesReducer,
    initialInquiryId,
    createInitialPatientInquiriesState,
  )
  const stateRef = React.useRef(state)
  const detailRequestIdRef = React.useRef(0)
  const queueRequestRef = React.useRef<QueueRequest | null>(null)
  const reportAttemptRef = React.useRef<{ idempotencyKey: string; signature: string } | undefined>(undefined)
  stateRef.current = state

  const confirmLanguageSwitch = React.useCallback(
    () => Boolean(stateRef.current.composer.text.trim() || stateRef.current.composer.file),
    [],
  )
  useLanguageSwitchRoute({
    locale,
    targets: {
      de: patientInquiriesPath('de', initialInquiryId),
      en: patientInquiriesPath('en', initialInquiryId),
    },
    requiresConfirmation: confirmLanguageSwitch,
  })

  const endSession = React.useCallback(() => {
    detailRequestIdRef.current += 1
    queueRequestRef.current = null
    dispatch({ type: 'session-ended' })
  }, [])

  const loadQueue = React.useCallback(
    async function requestQueue(filterOverride?: PatientInquiryFilter, cursor?: string): Promise<void> {
      const current = stateRef.current
      const filter = filterOverride ?? current.filter
      const scope: PatientInquiryQueueScope = { filter, limit: QUEUE_LIMIT }
      const active = queueRequestRef.current
      if (cursor && active?.filter === filter) {
        if (!active.cursor) {
          active.loadMoreAfterRefresh = true
          dispatch({ scope, type: 'queue-load-more-started' })
        }
        return
      }
      const request: QueueRequest = {
        filter,
        cursor,
        loadMoreAfterRefresh: active?.filter === filter && active.loadMoreAfterRefresh,
      }
      queueRequestRef.current = request
      dispatch({ scope, type: cursor ? 'queue-load-more-started' : 'queue-loading' })
      try {
        const input: PatientInquiryQueueInput = {
          ...(cursor ? { cursor } : {}),
          lifecycle: filter,
          limit: QUEUE_LIMIT,
        }
        const queue = await api.readQueue(input)
        if (request !== queueRequestRef.current) return
        queueRequestRef.current = null
        dispatch({ queue, scope, type: cursor ? 'queue-page-loaded' : 'queue-loaded' })
        if (request.loadMoreAfterRefresh) {
          const previous = current.queue.data
          const nextCursor = previous?.changeCursor === queue.changeCursor ? previous.nextCursor : queue.nextCursor
          if (nextCursor) void requestQueue(filter, nextCursor)
        }
      } catch (error: unknown) {
        if (isSessionError(error)) {
          endSession()
          return
        }
        if (request !== queueRequestRef.current) return
        queueRequestRef.current = null
        dispatch({
          message: messageForError(t, error, t('inbox.error.connection')),
          type: cursor ? 'queue-page-failed' : 'queue-failed',
        })
      }
    },
    [api, endSession, t],
  )

  const loadDetail = React.useCallback(
    async (inquiryId: string): Promise<PatientInquiryDetailDTO | null> => {
      const current = stateRef.current
      const requestId = ++detailRequestIdRef.current
      const currentDetail = current.detail.data?.id === inquiryId ? current.detail : undefined
      if (!currentDetail?.data) dispatch({ type: 'detail-loading' })
      try {
        const result = await api.readDetail({
          inquiryId,
          ...(currentDetail?.changeCursor ? { knownChangeCursor: currentDetail.changeCursor } : {}),
          ...(typeof currentDetail?.data?.revision === 'number' ? { knownRevision: currentDetail.data.revision } : {}),
        })
        if (requestId !== detailRequestIdRef.current) return null
        dispatch({ changeCursor: result.changeCursor, inquiry: result.inquiry, type: 'detail-loaded' })
        return result.inquiry
      } catch (error: unknown) {
        if (isSessionError(error)) {
          endSession()
          return null
        }
        if (requestId !== detailRequestIdRef.current) return null
        if (error instanceof PatientInquiriesApiError && error.code === 'INQUIRY_NOT_FOUND') {
          dispatch({ message: t('inbox.error.unavailable'), type: 'detail-unavailable' })
          return null
        }
        dispatch({ message: messageForError(t, error, t('inbox.error.connection')), type: 'detail-failed' })
        return null
      }
    },
    [api, endSession, t],
  )

  const markVisibleDetailRead = React.useCallback(
    async (inquiry: PatientInquiryDetailDTO): Promise<void> => {
      if (!inquiry.unread.isUnread) return
      const activityId = latestVisibleClinicActivityId(inquiry)
      if (!activityId) return
      try {
        const result = await api.updateReadPosition({ activityId, inquiryId: inquiry.id, mode: 'read' })
        dispatch({ inquiryId: inquiry.id, type: 'read-position-updated', unread: result.unread })
      } catch (error: unknown) {
        if (isSessionError(error)) endSession()
      }
    },
    [api, endSession],
  )

  const loadInbox = React.useCallback(
    (inbox: HTMLDivElement | null) => {
      if (!inbox) return
      let attached = true
      queueMicrotask(() => {
        if (!attached || stateRef.current.sessionEnded) return
        void loadQueue()
        if (initialInquiryId) {
          void loadDetail(initialInquiryId).then((inquiry) => {
            if (attached && inquiry) void markVisibleDetailRead(inquiry)
          })
        }
      })
      return () => {
        attached = false
        detailRequestIdRef.current += 1
        queueRequestRef.current = null
      }
    },
    [initialInquiryId, loadDetail, loadQueue, markVisibleDetailRead],
  )

  const restoreInboxFocus = React.useCallback(
    (queue: HTMLDivElement | null) => {
      if (!queue || mode !== 'index' || state.queue.status !== 'ready') return
      let inquiryId: string | null = null
      try {
        inquiryId = window.sessionStorage.getItem(FOCUS_RETURN_KEY)
        if (inquiryId) window.sessionStorage.removeItem(FOCUS_RETURN_KEY)
      } catch {
        return
      }
      if (!inquiryId) return
      if (document.activeElement === document.body) findInquiryRow(inquiryId)?.focus()
    },
    [mode, state.queue.status],
  )

  const pollInbox = React.useCallback(
    (inbox: HTMLDivElement | null) => {
      if (!inbox || state.sessionEnded) return
      const refreshVisibleData = (event?: Event) => {
        if (document.visibilityState !== 'visible' || navigator.onLine === false) return
        void loadQueue()
        if (event?.type !== 'patient-inquiries-updated') void refreshPreparations()
        const inquiryId = stateRef.current.selectedInquiryId
        if (inquiryId) void loadDetail(inquiryId)
      }
      const interval = window.setInterval(refreshVisibleData, pollIntervalMs)
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') refreshVisibleData()
      }
      window.addEventListener('focus', refreshVisibleData)
      window.addEventListener('online', refreshVisibleData)
      window.addEventListener('patient-inquiries-updated', refreshVisibleData)
      document.addEventListener('visibilitychange', handleVisibility)
      return () => {
        window.clearInterval(interval)
        window.removeEventListener('focus', refreshVisibleData)
        window.removeEventListener('online', refreshVisibleData)
        window.removeEventListener('patient-inquiries-updated', refreshVisibleData)
        document.removeEventListener('visibilitychange', handleVisibility)
      }
    },
    [loadDetail, loadQueue, pollIntervalMs, state.sessionEnded, refreshPreparations],
  )

  const detailView = React.useMemo<PatientInquiryDetailView | undefined>(() => {
    if (!state.detail.data) return undefined
    return {
      ...state.detail.data,
      timeline: state.detail.data.timeline.map((item) => ({
        ...item,
        ...(item.kind === 'external-message' && item.attachment
          ? { attachmentDownloadHref: api.attachmentDownloadHref(item.attachment.id) }
          : {}),
      })),
    }
  }, [api, state.detail.data])

  const selectInquiry = React.useCallback((inquiryId: string) => {
    try {
      window.sessionStorage.setItem(FOCUS_RETURN_KEY, inquiryId)
    } catch {}
  }, [])

  const goBack = React.useCallback(() => {
    detailRequestIdRef.current += 1
    dispatch({ type: 'inquiry-cleared' })
  }, [])

  const selectFilter = React.useCallback(
    (filter: PatientInquiryFilter) => {
      dispatch({ filter, type: 'filter-changed' })
      void loadQueue(filter)
    },
    [loadQueue],
  )

  const selectFile = React.useCallback(
    (file?: File) => {
      const current = stateRef.current
      const oldDraftId = current.composer.attachmentDraftId
      if (oldDraftId && current.selectedInquiryId) {
        void api.discardDraft({ draftId: oldDraftId, inquiryId: current.selectedInquiryId }).catch(() => undefined)
      }
      dispatch({
        file,
        fileError: file && !validatePatientInquiryFile(file) ? t('inbox.error.attachment') : undefined,
        type: 'composer-file-changed',
      })
    },
    [api, t],
  )

  const send = React.useCallback(
    async (retry: boolean): Promise<void> => {
      const current = stateRef.current
      const inquiry = current.detail.data
      const inquiryId = current.selectedInquiryId
      if (!inquiry || !inquiryId || inquiry.lifecycle !== 'open' || !inquiry.actions.canReply) return
      const text = current.composer.text
      if (!text.trim() && !current.composer.file) return

      const idempotencyKey = current.composer.idempotencyKey ?? createMessageKey()
      let draftId = current.composer.attachmentDraftId
      let messageAttempted = false

      if (retry) {
        if (!current.composer.retryReady || !current.composer.idempotencyKey) return
        dispatch({ type: 'send-retry-started' })
      } else {
        dispatch({ idempotencyKey, type: 'send-started' })
      }

      try {
        if (!retry && current.composer.file && !draftId) {
          dispatch({ type: 'upload-started' })
          const draft = await api.createDraft({
            fileName: current.composer.file.name,
            inquiryId,
            mimeType: current.composer.file
              .type as PatientInquiryDetailDTO['attachmentConstraints']['acceptedMimeTypes'][number],
            sizeBytes: current.composer.file.size,
          })
          draftId = draft.draftId
          try {
            await api.uploadDraft({
              file: current.composer.file,
              onProgress: (progress) => dispatch({ progress, type: 'upload-progressed' }),
              upload: draft.upload,
            })
            await api.finalizeDraft({ draftId, inquiryId })
          } catch (error: unknown) {
            void api.discardDraft({ draftId, inquiryId }).catch(() => undefined)
            throw error
          }
          dispatch({ draftId, type: 'attachment-draft-ready' })
        }

        messageAttempted = true
        const result = await api.sendMessage({
          ...(draftId ? { attachmentDraftId: draftId } : {}),
          expectedRevision: inquiry.revision,
          idempotencyKey,
          inquiryId,
          ...(text ? { text } : {}),
        })
        dispatch({ inquiry: result.inquiry, type: 'send-succeeded' })
        void loadQueue()
      } catch (error: unknown) {
        if (isSessionError(error)) {
          endSession()
          return
        }
        if (error instanceof PatientInquiriesApiError && error.code === 'INQUIRY_CONFLICT' && error.current) {
          dispatch({
            inquiry: error.current,
            message: t('inbox.error.replyConflict'),
            type: 'send-conflict',
          })
          return
        }
        if (messageAttempted && error instanceof PatientInquiriesApiError && error.ambiguous) {
          dispatch({ draftId, idempotencyKey, type: 'send-ambiguous' })
          await loadDetail(inquiryId)
          return
        }
        dispatch({
          message: messageForError(t, error, t('inbox.error.notSent')),
          resetIdentity: !messageAttempted,
          retryReady: messageAttempted,
          type: 'send-failed',
        })
      }
    },
    [api, endSession, loadDetail, loadQueue, t],
  )

  const clearFailedMessage = React.useCallback(() => {
    const current = stateRef.current
    if (current.composer.attachmentDraftId && current.selectedInquiryId) {
      void api
        .discardDraft({ draftId: current.composer.attachmentDraftId, inquiryId: current.selectedInquiryId })
        .catch(() => undefined)
    }
    dispatch({ type: 'composer-cleared' })
  }, [api])

  const submitReport = React.useCallback(
    async (target: InquiryReportTarget, values: InquiryReportFormValues): Promise<{ error?: string; ok: boolean }> => {
      const signature = JSON.stringify({ target, values })
      const previousAttempt = reportAttemptRef.current
      const idempotencyKey =
        previousAttempt?.signature === signature ? previousAttempt.idempotencyKey : createMessageKey()
      reportAttemptRef.current = { idempotencyKey, signature }
      try {
        await api.report({
          ...values,
          idempotencyKey,
          inquiryId: target.inquiryId,
          targetId: target.targetId,
          targetType: target.targetType,
        })
        reportAttemptRef.current = undefined
        return { ok: true }
      } catch (error: unknown) {
        if (isSessionError(error)) {
          endSession()
          return { error: t('inbox.session.title'), ok: false }
        }
        return { error: messageForError(t, error, t('inbox.moderation.report.failed')), ok: false }
      }
    },
    [api, endSession, t],
  )

  const submitAppeal = React.useCallback(
    async (caseId: string, values: InquiryAppealFormValues): Promise<{ error?: string; ok: boolean }> => {
      try {
        await api.appeal({ caseId, ...values })
        const inquiryId = stateRef.current.selectedInquiryId
        if (inquiryId) await loadDetail(inquiryId)
        return { ok: true }
      } catch (error: unknown) {
        if (isSessionError(error)) {
          endSession()
          return { error: t('inbox.session.title'), ok: false }
        }
        return { error: messageForError(t, error, t('inbox.moderation.appeal.failed')), ok: false }
      }
    },
    [api, endSession, loadDetail, t],
  )

  const resolvedMode = state.selectedInquiryId ? 'detail' : mode
  const attachInbox = React.useCallback(
    (inbox: HTMLDivElement | null) => {
      if (!inbox) return
      const cancelLoad = loadInbox(inbox)
      const cancelPreparation = reconcileInitialPreparations(inbox)
      const stopPolling = pollInbox(inbox)
      return () => {
        stopPolling?.()
        cancelPreparation?.()
        cancelLoad?.()
      }
    },
    [loadInbox, pollInbox, reconcileInitialPreparations],
  )

  return (
    <PatientInquiriesPage
      inboxRef={attachInbox}
      queueRef={restoreInboxFocus}
      actions={{
        clearFailedMessage,
        goBack,
        loadMore: () => {
          const current = stateRef.current
          const cursor = current.queue.data?.nextCursor
          if (cursor && !current.queue.loadingMore) {
            void loadQueue(current.filter, cursor)
          }
        },
        retryDetail: () => {
          const inquiryId = stateRef.current.selectedInquiryId
          if (inquiryId) void loadDetail(inquiryId)
        },
        retryQueue: () => void loadQueue(),
        retrySend: () => {
          const composer = stateRef.current.composer
          void send(Boolean(composer.idempotencyKey && composer.retryReady))
        },
        selectFile,
        selectFilter,
        selectInquiry,
        sendMessage: () => void send(false),
        submitAppeal,
        submitReport,
        updateMessage: (text) => dispatch({ text, type: 'composer-text-changed' }),
      }}
      detailView={detailView}
      locale={locale}
      loginHref={loginHref}
      mode={resolvedMode}
      state={state}
      preparations={initialPreparations ? { ...preparations, signInHref: loginHref } : undefined}
    />
  )
}
