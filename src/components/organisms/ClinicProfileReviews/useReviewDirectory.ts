import { useCallback, useRef, useState } from 'react'

import { afterNextPaint } from '@/utilities/after-next-paint'
import { useClinicProfileCopy } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import {
  clinicReviewPageSize,
  type ClinicDetailReview,
  type ClinicReviewPage,
  type ClinicReviewQuery,
} from '@/features/clinicDetail/contracts'
import type { ClinicReviewsCopy } from '@/features/clinicDetail/reviewsCopy'
import type { ClinicProfileReviewsProps } from './ClinicProfileReviews'

export function getReviewNoticeText(review: ClinicDetailReview, copy: ClinicReviewsCopy): string | undefined {
  if (review.kind === 'placeholder') return copy.moderationPlaceholder
  if (review.notice?.kind === 'context') return review.notice.text
  if (review.notice?.kind === 'redaction') return copy.moderationRedaction
}

const initial: ClinicReviewQuery = {
  page: 1,
  query: '',
  doctor: 'all',
  treatment: 'all',
  rating: 'all',
  sort: 'newest',
}

function localPage(
  { reviews, navigation, inPanel }: ClinicProfileReviewsProps,
  { query, rating, treatment, doctor, sort, page }: ClinicReviewQuery,
  copy: ClinicReviewsCopy,
): ClinicReviewPage {
  const term = query.trim().toLowerCase()
  const matches = reviews.items.filter((review) => {
    if (rating !== 'all' && review.ratingValue !== Number(rating)) return false
    const text = review.kind === 'text' ? review : undefined
    if (doctor !== 'all' && text?.doctor?.id !== doctor) return false
    if (treatment !== 'all' && text?.treatment?.id !== treatment) return false
    if (!term) return true
    return [
      review.authorName,
      text?.comment,
      getReviewNoticeText(review, copy),
      navigation?.doctors.find(({ id }) => id === text?.doctor?.id)?.name ?? text?.doctor?.publicName,
      navigation?.treatments.find(({ id }) => id === text?.treatment?.id)?.name ?? text?.treatment?.publicName,
    ].some((value) => value?.toLowerCase().includes(term))
  })
  matches.sort((a, b) => {
    const difference =
      sort === 'highest' ? b.ratingValue - a.ratingValue : sort === 'lowest' ? a.ratingValue - b.ratingValue : 0
    return difference || b.reviewDate.localeCompare(a.reviewDate)
  })
  const start = (page - 1) * clinicReviewPageSize
  return {
    page,
    items: inPanel ? matches : matches.slice(start, start + clinicReviewPageSize),
    totalCount: matches.length,
  }
}

type DirectoryState = {
  query: ClinicReviewQuery
  data?: ClinicReviewPage
  status: 'initial' | 'pending' | 'failed' | 'ready'
}

function appendPage(previous: ClinicReviewPage, current: ClinicReviewPage) {
  const before = previous.items.slice(0, (current.page - 1) * clinicReviewPageSize)
  const items = new Map([...before, ...current.items].map((item) => [item.id, item]))
  return { ...current, items: [...items.values()] }
}

export function useReviewDirectory(props: ClinicProfileReviewsProps) {
  const { loadPage, reviews, inPanel } = props
  const copy = useClinicProfileCopy()
  const [state, setState] = useState<DirectoryState>({ query: initial, status: 'initial' })
  const cancel = useRef<(() => void) | undefined>(undefined)
  const stop = useCallback(() => cancel.current?.(), [])
  const { query, status } = state

  const request = (next: ClinicReviewQuery, appendTo?: ClinicReviewPage, typing = false) => {
    stop()
    if (!loadPage) {
      setState({ query: next, status: 'ready' })
      return
    }

    const controller = new AbortController()
    setState({ query: next, data: appendTo, status: 'pending' })
    const start = () => {
      void loadPage(next, controller.signal).then(
        (page) => {
          if (controller.signal.aborted) return
          if (appendTo && appendTo.totalCount !== page.totalCount) {
            request({ ...next, page: 1 })
            return
          }
          const data = appendTo ? appendPage(appendTo, page) : page
          setState({ query: next, status: 'ready', data })
        },
        () => {
          if (!controller.signal.aborted) setState({ query: next, status: 'failed', data: appendTo })
        },
      )
    }
    const cancelStart = typing ? afterNextPaint(start, 300) : undefined
    cancel.current = () => {
      cancelStart?.()
      controller.abort()
    }
    if (!typing) start()
  }

  const data = !loadPage
    ? localPage(props, query, copy.review)
    : status === 'initial'
      ? { ...reviews, page: 1 }
      : state.data
  const page = data?.page ?? query.page
  const total = data?.totalCount ?? 0
  const pageCount = Math.ceil(total / clinicReviewPageSize)

  return {
    query,
    total,
    page,
    pageCount,
    visible: data?.items ?? [],
    start: inPanel ? 0 : (page - 1) * clinicReviewPageSize,
    pending: status === 'pending',
    failed: status === 'failed',
    stop,
    update: (patch: Partial<Omit<ClinicReviewQuery, 'page'>>) =>
      request({ ...query, ...patch, page: 1 }, undefined, Boolean(patch.query)),
    navigate: (next: number) => request({ ...query, page: next }, inPanel ? data : undefined),
    retry: () => request(query, state.data),
  }
}
