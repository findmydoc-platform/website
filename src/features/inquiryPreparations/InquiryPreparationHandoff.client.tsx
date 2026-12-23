'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { InquiryPreparationNoticesProps } from '@/components/organisms/InquiryPreparationNotices/Component'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { readPreparations, submitPreparation } from './browserGateway'
import type { PreparationReceipt } from './responses'

const ATTEMPT_STORAGE_PREFIX = 'patient-inquiries:submission-attempt:'

function readPendingAttempts(): Record<string, string> {
  const attempts: Record<string, string> = {}
  for (let index = window.sessionStorage.length - 1; index >= 0; index--) {
    const key = window.sessionStorage.key(index)
    if (!key?.startsWith(ATTEMPT_STORAGE_PREFIX)) continue
    const raw = window.sessionStorage.getItem(key)
    let stored: { attemptKey?: unknown; expiresAt?: unknown } | null = null
    try {
      stored = JSON.parse(raw || 'null') as {
        attemptKey?: unknown
        expiresAt?: unknown
      } | null
    } catch {}
    if (
      typeof stored?.attemptKey === 'string' &&
      typeof stored.expiresAt === 'string' &&
      Date.parse(stored.expiresAt) > Date.now()
    ) {
      attempts[key.slice(ATTEMPT_STORAGE_PREFIX.length)] = stored.attemptKey
    } else {
      window.sessionStorage.removeItem(key)
    }
  }
  return attempts
}

function rememberAttempt(reference: string, attemptKey: string, expiresAt: string) {
  window.sessionStorage.setItem(ATTEMPT_STORAGE_PREFIX + reference, JSON.stringify({ attemptKey, expiresAt }))
}

function forgetAttempt(reference: string) {
  try {
    window.sessionStorage.removeItem(ATTEMPT_STORAGE_PREFIX + reference)
  } catch {}
}

function settlesAttempt(result: PreparationReceipt, attemptKey?: string) {
  return (
    result.status === 'submitted' ||
    ((result.status === 'selection-invalid' || result.status === 'try-again') &&
      (!attemptKey || result.attemptKey === attemptKey))
  )
}

export function useInquiryPreparationHandoff({
  initialItems,
  initialError,
  locale,
}: {
  initialItems?: PreparationReceipt[]
  initialError?: string
  locale: UiCopyLocale
}) {
  const t = useTranslations('website.inquiry')
  const [items, setItems] = useState(initialItems ?? [])
  const itemsRef = useRef(items)
  itemsRef.current = items
  const [announcements, setAnnouncements] = useState<{ reference: string; message: string }[]>([])
  const pendingAnnouncements = useRef<typeof announcements>([])
  useLayoutEffect(() => {
    pendingAnnouncements.current = []
  }, [announcements])
  const initialUnresolved = (initialItems ?? [])
    .filter((item) => !['submitted', 'selection-invalid', 'sign-in-required'].includes(item.status))
    .map((item) => item.reference)
  const [loading, setLoading] = useState<string[]>(initialUnresolved)
  const pendingAttempts = useRef<Record<string, string>>({})
  const submitted = useRef(new Map<string, PreparationReceipt>())
  const storageReady = useRef(false)
  const statusReads = useRef<AbortController | null>(null)
  const refreshing = useRef(false)
  const [unknown, setUnknown] = useState<string[]>(initialUnresolved)
  const unknownRef = useRef(unknown)
  unknownRef.current = unknown
  const [error, setError] = useState<string>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const applyResult = useCallback(
    (reference: string, result: PreparationReceipt | null) => {
      if (submitted.current.has(reference)) return
      setUnknown((current) =>
        result && result.status !== 'outcome-unknown'
          ? current.filter((item) => item !== reference)
          : [...current.filter((item) => item !== reference), reference],
      )
      if (!result) return
      setError(undefined)
      if (result.status !== 'outcome-unknown') {
        delete pendingAttempts.current[reference]
        forgetAttempt(reference)
      }
      setItems((current) =>
        current.map((entry) =>
          entry.reference === reference
            ? {
                ...entry,
                ...result,
                clinicName: result.clinicName || entry.clinicName,
              }
            : entry,
        ),
      )
      if (result.status === 'submitted') {
        submitted.current.set(reference, result)
        setErrors((current) => (current[reference] ? { ...current, [reference]: '' } : current))
        setLoading((current) => current.filter((item) => item !== reference))
        const clinic = result.clinicName || itemsRef.current.find((item) => item.reference === reference)?.clinicName
        const message = clinic ? t('handoff.sentAnnouncement', { clinic }) : t('handoff.sentAnnouncementWithoutClinic')
        pendingAnnouncements.current = [...pendingAnnouncements.current, { reference, message }]
        setAnnouncements(pendingAnnouncements.current)
        window.dispatchEvent(new Event('patient-inquiries-updated'))
      }
    },
    [t],
  )
  const applyConfirmations = useCallback(
    (prepared: PreparationReceipt[]) => {
      const visible = new Set(itemsRef.current.map((item) => item.reference))
      for (const item of prepared) {
        if (item.status === 'submitted' && visible.has(item.reference)) applyResult(item.reference, item)
      }
    },
    [applyResult],
  )
  const reconcile = useCallback(
    async (reference: string, attemptKey?: string, signal?: AbortSignal): Promise<PreparationReceipt | null> => {
      const matches = (item: PreparationReceipt) => item.reference === reference && settlesAttempt(item, attemptKey)
      try {
        const prepared = await readPreparations(signal, (items) => {
          if (!signal?.aborted) applyConfirmations(items)
          return items.some(matches)
        })
        return prepared.find(matches) ?? null
      } catch {
        return null
      }
    },
    [applyConfirmations],
  )
  const send = useCallback(
    async (item: PreparationReceipt, retry: boolean) => {
      const { reference, expiresAt } = item
      if (submitted.current.has(reference)) return
      setErrors((current) => ({ ...current, [reference]: '' }))
      setLoading((current) => [...current, reference])
      const attemptKey = crypto.randomUUID()
      try {
        rememberAttempt(reference, attemptKey, expiresAt)
      } catch {
        applyResult(reference, null)
        setError(t('handoff.storageError'))
        setLoading((current) => current.filter((item) => item !== reference))
        return
      }
      pendingAttempts.current[reference] = attemptKey
      let result: PreparationReceipt | null
      try {
        result = await submitPreparation({ reference, retry, attemptKey, hold: item.status === 'selection-invalid' })
        if (submitted.current.has(reference)) return
        if (result.status === 'outcome-unknown' && result.attemptKey) {
          pendingAttempts.current[reference] = result.attemptKey
          rememberAttempt(reference, result.attemptKey, expiresAt)
        }
        if (result.status === 'outcome-unknown')
          result = await reconcile(reference, pendingAttempts.current[reference], statusReads.current?.signal)
      } catch {
        if (submitted.current.has(reference)) return
        applyResult(reference, null)
        result = await reconcile(reference, attemptKey, statusReads.current?.signal)
      }
      if (statusReads.current?.signal.aborted || submitted.current.has(reference)) return
      applyResult(reference, result)
      if (retry && result?.status === 'try-again')
        setErrors((current) => ({
          ...current,
          [reference]: t('handoff.retryError'),
        }))
      setLoading((current) => current.filter((item) => item !== reference))
    },
    [applyResult, reconcile, t],
  )
  const reconcileInitialPreparations = useCallback(
    (inbox: HTMLDivElement | null) => {
      if (!inbox || !initialItems) return
      let disposed = false
      const reads = new AbortController()
      statusReads.current = reads
      try {
        pendingAttempts.current = readPendingAttempts()
        storageReady.current = true
      } catch {
        setError(t('handoff.storageError'))
        setLoading([])
        return () => reads.abort()
      }
      queueMicrotask(() => {
        if (disposed) return
        void readPreparations(reads.signal)
          .then(async (prepared) => {
            if (disposed) return
            const reconciled = prepared.map((item) => {
              const confirmed = submitted.current.get(item.reference)
              if (confirmed) return confirmed
              const attemptKey = pendingAttempts.current[item.reference]
              if (settlesAttempt(item, attemptKey)) {
                delete pendingAttempts.current[item.reference]
                forgetAttempt(item.reference)
              } else if (attemptKey) {
                return { ...item, status: 'outcome-unknown' as const }
              }
              if (item.status === 'saved-not-sent') {
                const initial = initialItems.find((entry) => entry.reference === item.reference)
                if (initial?.status === 'selection-invalid') return initial
              }
              return item
            })
            const visible = reconciled
              .filter(
                (item) =>
                  item.status !== 'submitted' || initialItems.some((initial) => initial.reference === item.reference),
              )
              .map((item) => ({
                ...item,
                clinicName:
                  item.clinicName || initialItems.find((initial) => initial.reference === item.reference)?.clinicName,
              }))
            setUnknown(visible.filter((item) => item.status === 'outcome-unknown').map((item) => item.reference))
            setLoading(
              visible
                .filter(
                  (item) =>
                    item.status === 'outcome-unknown' ||
                    ((item.status === 'saved-not-sent' || item.status === 'selection-invalid') && !item.firstAttemptAt),
                )
                .map((item) => item.reference),
            )
            itemsRef.current = visible
            setItems(visible)
            applyConfirmations(visible)
            for (const item of visible) {
              if (disposed) return
              if (submitted.current.has(item.reference)) continue
              if ((item.status === 'saved-not-sent' || item.status === 'selection-invalid') && !item.firstAttemptAt)
                await send(item, false)
              else if (item.status === 'outcome-unknown') {
                const attemptKey = pendingAttempts.current[item.reference] ?? item.attemptKey
                if (attemptKey) pendingAttempts.current[item.reference] = attemptKey
                const result = await reconcile(item.reference, attemptKey, reads.signal)
                if (disposed) return
                applyResult(item.reference, result)
                setLoading((current) => current.filter((reference) => reference !== item.reference))
              }
            }
          })
          .catch(() => {
            if (!disposed) {
              setError(initialError || t('handoff.readError'))
              setLoading([])
            }
          })
      })
      return () => {
        disposed = true
        reads.abort()
      }
    },
    [initialItems, initialError, send, applyResult, applyConfirmations, reconcile, t],
  )

  async function checkStatus(reference: string) {
    setLoading((current) => [...current, reference])
    if (!storageReady.current) {
      try {
        pendingAttempts.current = readPendingAttempts()
        storageReady.current = true
        setError(undefined)
      } catch {
        setLoading((current) => current.filter((item) => item !== reference))
        return
      }
    }
    applyResult(reference, await reconcile(reference, pendingAttempts.current[reference], statusReads.current?.signal))
    setLoading((current) => current.filter((item) => item !== reference))
  }
  const refresh = useCallback(async () => {
    if (refreshing.current || !storageReady.current || statusReads.current?.signal.aborted) return
    const pending = itemsRef.current.filter(
      (item) => item.status === 'outcome-unknown' || unknownRef.current.includes(item.reference),
    )
    if (!pending.length) return
    refreshing.current = true
    try {
      const signal = statusReads.current?.signal
      const prepared = await readPreparations(signal)
      if (signal?.aborted) return
      setError(undefined)
      applyConfirmations(prepared)
      for (const item of pending) {
        const result = prepared.find((entry) => entry.reference === item.reference)
        if (result && settlesAttempt(result, pendingAttempts.current[item.reference] ?? item.attemptKey))
          applyResult(item.reference, result)
      }
    } catch {
    } finally {
      refreshing.current = false
    }
  }, [applyConfirmations, applyResult])
  return {
    locale,
    items,
    loading,
    unknown,
    error,
    errors,
    announcement: announcements.map((item) => item.message).join(' '),
    announcementKey: announcements.at(-1)?.reference,
    reconcileInitialPreparations,
    refresh,
    onRetry: (reference) => {
      const item = items.find((entry) => entry.reference === reference)
      if (item?.status === 'try-again') void send(item, true)
    },
    onCheckStatus: (reference) => {
      void checkStatus(reference)
    },
  } satisfies InquiryPreparationNoticesProps & {
    announcement: string
    announcementKey?: string
    reconcileInitialPreparations: (inbox: HTMLDivElement | null) => void | (() => void)
    refresh: () => Promise<void>
  }
}
