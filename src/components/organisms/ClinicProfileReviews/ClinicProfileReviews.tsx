'use client'

import * as React from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Heading } from '@/components/atoms/Heading'
import { Input } from '@/components/atoms/input'
import { RatingStars } from '@/components/molecules/RatingSummary'
import { ClinicProfilePagination } from '@/components/organisms/ClinicProfile/ClinicProfilePagination'
import clinicStyles from '@/components/organisms/ClinicProfile/ClinicProfileMotion.module.css'
import type {
  ClinicDetailReview,
  ClinicDetailReviewReference,
  ClinicDetailReviews,
  LoadClinicReviews,
} from '@/features/clinicDetail/contracts'
import { useClinicProfileCopy } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { getReviewNoticeText, useReviewDirectory } from './useReviewDirectory'
import { ReviewReportForm, type ReviewReporting } from './ReviewReportForm'
import { ReviewFilters } from './ReviewFilters'
import motion from './ClinicProfileReviews.module.css'

function animateReviewFeedback(element: HTMLElement | null, frames: Keyframe[], duration: number, id: string) {
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (!element || preference.matches) return
  const animation = element.animate(frames, { duration, easing: 'cubic-bezier(.2,.7,.2,1)' })
  animation.id = id
  const stopOnReduce = (event: MediaQueryListEvent) => {
    if (event.matches) animation.cancel()
  }
  preference.addEventListener('change', stopOnReduce)
  const release = () => preference.removeEventListener('change', stopOnReduce)
  void animation.finished.then(release, release)
  return animation
}

type ReviewDetailKind = 'doctor' | 'treatment'
type ReviewDetailTarget = { id: string; name: string }
export type ClinicReviewNavigation = {
  doctors: readonly ReviewDetailTarget[]
  treatments: readonly (ReviewDetailTarget & { doctorIds?: readonly string[] })[]
  openDetail: (type: ReviewDetailKind, id: string, opener: HTMLElement) => void
}

function ReviewContext({
  review,
  navigation,
}: {
  review: Extract<ClinicDetailReview, { kind: 'text' }>
  navigation?: ClinicReviewNavigation
}) {
  const copy = useClinicProfileCopy()
  const entries: {
    type: ReviewDetailKind
    reference?: ClinicDetailReviewReference
    targets?: readonly ReviewDetailTarget[]
  }[] = [
    { type: 'treatment', reference: review.treatment, targets: navigation?.treatments },
    { type: 'doctor', reference: review.doctor, targets: navigation?.doctors },
  ]
  const items = entries.flatMap(({ type, reference, targets }) => {
    if (!reference) return []
    const target = targets?.find((item) => item.id === reference.id)
    const name = target?.name || reference.publicName?.trim()
    return name ? [{ type, name, target }] : []
  })

  if (!items.length) return null

  return (
    <ul
      role="list"
      aria-label={copy.reviews.contextLabel}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-relaxed"
    >
      {items.map(({ type, name, target }) => (
        <li key={type} className="max-w-full min-w-0 [overflow-wrap:anywhere]">
          {target && navigation ? (
            <Button
              type="button"
              variant="link"
              size="clear"
              aria-haspopup="dialog"
              className="h-auto min-h-11 max-w-full items-center px-0 text-left text-xs [overflow-wrap:anywhere] whitespace-normal text-primary-hover underline"
              onClick={(event) => navigation.openDetail(type, target.id, event.currentTarget)}
            >
              {name}
            </Button>
          ) : (
            <span className={clinicStyles.quietText}>{name}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

export function ReviewEntry({
  review,
  preview = false,
  navigation,
  reporting,
  responseOpen,
  onResponseToggle,
}: {
  review: ClinicDetailReview
  preview?: boolean
  navigation?: ClinicReviewNavigation
  reporting?: ReviewReporting
  responseOpen?: boolean
  onResponseToggle?: (open: boolean) => void
}) {
  const copy = useClinicProfileCopy()
  const reviewCopy = copy.review
  const notice = getReviewNoticeText(review, reviewCopy)
  const name = review.authorName?.trim() || reviewCopy.patient
  const responseBody = React.useRef<HTMLDivElement>(null)
  const responseMotion = React.useRef<Animation | undefined>(undefined)
  const cancelResponseMotionOnDetach = React.useCallback((entry: HTMLElement | null) => {
    if (entry) return () => responseMotion.current?.cancel()
  }, [])
  return (
    <article
      ref={cancelResponseMotionOnDetach}
      className={
        preview
          ? 'space-y-3 py-2 not-first:border-t not-first:border-border not-first:pt-5 sm:pt-2 sm:pr-6 sm:not-first:border-t-0 sm:not-first:pt-2 sm:even:pr-0 sm:even:pl-6'
          : 'space-y-4 border-t border-border py-6'
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          className={`flex shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-secondary ${preview ? 'size-9 text-xs' : 'size-10 text-sm'}`}
        >
          {name.charAt(0).toLocaleUpperCase(copy.locale)}
        </span>
        <div className="min-w-0 flex-1 text-xs leading-normal">
          <p className="font-bold [overflow-wrap:anywhere]">{name}</p>
          <time dateTime={review.reviewDate} className={`${clinicStyles.smallMetadata} mt-0.5 block`}>
            {reviewCopy.formatDate(review.reviewDate)}
          </time>
        </div>
        <RatingStars
          value={review.ratingValue}
          label={reviewCopy.ratingLabel(review.ratingValue)}
          emptyStarClassName="fill-none text-primary"
        />
      </div>
      {review.kind === 'text' ? (
        <>
          <ReviewContext review={review} navigation={navigation} />
          <p
            className={`max-w-[76ch] leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-line text-foreground/75 ${preview ? 'text-[13px]' : 'text-sm'}`}
          >
            {review.comment}
          </p>
          {notice ? <ReviewNotice notice={notice} /> : null}
          {review.response && !preview ? (
            <details
              className={`${motion.response} rounded-xl bg-[#f6f9fd] text-xs leading-relaxed text-primary`}
              open={responseOpen}
              onToggle={(event) => {
                onResponseToggle?.(event.currentTarget.open)
                responseMotion.current?.cancel()
                if (event.currentTarget.open) {
                  responseMotion.current = animateReviewFeedback(
                    responseBody.current,
                    [{ transform: 'translateY(-3px)' }, { transform: 'none' }],
                    160,
                    'review-response',
                  )
                }
              }}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-medium focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                {copy.reviews.readResponse}{' '}
                <ChevronDown aria-hidden="true" className={`${motion.responseChevron} size-4 shrink-0`} />
              </summary>
              <div ref={responseBody} className="space-y-2 px-4 pb-4 text-secondary">
                <p className="font-semibold [overflow-wrap:anywhere]">{review.response.clinicName}</p>
                <time className={clinicStyles.smallMetadata} dateTime={review.response.approvedAt}>
                  {reviewCopy.formatDate(review.response.approvedAt)}
                </time>
                <p className="max-w-[76ch] leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-line">
                  {review.response.body}
                </p>
              </div>
            </details>
          ) : null}
          {!preview && reporting ? (
            <ReviewReportForm reviewId={review.id} reporting={reporting} copy={reviewCopy.report} />
          ) : null}
        </>
      ) : null}
      {review.kind === 'placeholder' && notice ? <ReviewNotice notice={notice} unavailable /> : null}
    </article>
  )
}

function ReviewNotice({ notice, unavailable = false }: { notice: string; unavailable?: boolean }) {
  const { review } = useClinicProfileCopy()
  return (
    <div
      role="note"
      aria-label={unavailable ? review.unavailableLabel : review.moderationLabel}
      className="rounded-xl border border-primary/15 bg-primary/5 p-4 text-sm leading-6 [overflow-wrap:anywhere] text-secondary/75"
    >
      {notice}
    </div>
  )
}

export type ClinicProfileReviewsProps = {
  ratingValue: number | null
  reviews: ClinicDetailReviews
  inPanel?: boolean
  loadPage?: LoadClinicReviews
  navigation?: ClinicReviewNavigation
  reporting?: ReviewReporting
}

function LoadMoreReviews({ onMore }: { onMore: (manual: boolean) => void }) {
  const copy = useClinicProfileCopy()
  const ref = React.useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button || !window.IntersectionObserver) return
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) onMore(button === document.activeElement)
        },
        { rootMargin: '200px' },
      )
      observer.observe(button)
      return () => observer.disconnect()
    },
    [onMore],
  )

  return (
    <Button ref={ref} type="button" variant="secondary" className="min-h-11 rounded-full" onClick={() => onMore(true)}>
      {copy.review.showMore}
    </Button>
  )
}

function captureReviewPosition(results: HTMLElement | null) {
  if (!results?.parentElement) return
  const panel = results.closest<HTMLElement>('[data-review-scroll]')
  if (!panel) return
  const top = panel.getBoundingClientRect().top
  const entries = Array.from(results.parentElement.querySelectorAll('article'))
  const anchors = entries
    .filter((entry) => entry.getBoundingClientRect().bottom > top)
    .map((entry) => ({ entry, offset: entry.getBoundingClientRect().top }))
  const focused = document.activeElement
  const hadFocus = panel.contains(focused)
  return () => {
    const anchor = anchors.find(({ entry }) => entry.isConnected)
    if (anchor) panel.scrollTop += anchor.entry.getBoundingClientRect().top - anchor.offset
    if (hadFocus && !focused?.isConnected) results.focus({ preventScroll: true })
  }
}

export function ClinicProfileReviews(props: ClinicProfileReviewsProps) {
  const { ratingValue, reviews, navigation, reporting, loadPage, inPanel } = props
  const copy = useClinicProfileCopy()
  const reviewCopy = copy.review
  const resultsRef = React.useRef<HTMLParagraphElement>(null)
  const restorePosition = React.useRef<(() => void) | undefined>(undefined)
  const directory = useReviewDirectory(props, () => {
    restorePosition.current = captureReviewPosition(resultsRef.current)
  })
  React.useLayoutEffect(() => {
    restorePosition.current?.()
    restorePosition.current = undefined
  }, [directory.visible])
  const { query, rating, sort, doctor, treatment, page } = directory.query
  const { pending, failed, total, start, visible, pageCount, stop } = directory
  const [doctorCleared, setDoctorCleared] = React.useState(false)
  const [responses, setResponses] = React.useState<ReadonlySet<string>>(new Set())
  const searchRef = React.useRef<HTMLInputElement>(null)
  const appendStatusRef = React.useRef<HTMLParagraphElement>(null)
  const pendingPageFocus = React.useRef<number | null>(null)
  const resultMotion = React.useRef<Animation | undefined>(undefined)
  const cancelFilterMotionOnDetach = React.useCallback(
    (results: HTMLElement | null) => {
      if (results)
        return () => {
          resultMotion.current?.cancel()
          stop()
        }
    },
    [stop],
  )
  const confirmFilter = () => {
    resultMotion.current?.cancel()
    const results = resultsRef.current
    if (!results) return
    const colors = getComputedStyle(results)
    resultMotion.current = animateReviewFeedback(
      results,
      [{ color: colors.getPropertyValue('--primary') }, { color: colors.color }],
      320,
      'review-filter-result',
    )
  }
  const filterId = React.useId()
  const focusPageResults = React.useCallback(
    (region: HTMLParagraphElement | null) => {
      resultsRef.current = region
      if (!region || pending || pendingPageFocus.current !== page) return
      pendingPageFocus.current = null
      if (
        !region.closest('[hidden]') &&
        (document.activeElement === document.body || document.activeElement?.closest('nav'))
      )
        region.focus()
    },
    [page, pending],
  )
  const partial = !loadPage && (reviews.totalCount > reviews.items.length || reviews.hasMore === true)
  const focusFeedback = () => {
    const status = visible.length && inPanel ? appendStatusRef.current : resultsRef.current
    status?.focus({ preventScroll: true })
  }
  const changePage = (next: number) => {
    pendingPageFocus.current = next
    directory.navigate(next)
  }
  const update = (patch: Parameters<typeof directory.update>[0], cleared = false) => {
    pendingPageFocus.current = null
    if (patch.doctor !== undefined || patch.treatment !== undefined) setDoctorCleared(cleared)
    directory.update(patch)
    if (patch.query === undefined) confirmFilter()
    else resultMotion.current?.cancel()
  }
  const reset = () => {
    update({ query: '', rating: 'all', doctor: 'all', treatment: 'all' })
    confirmFilter()
    searchRef.current?.focus({ preventScroll: true })
  }

  return (
    <section ref={cancelFilterMotionOnDetach} aria-labelledby={inPanel ? undefined : `${filterId}-heading`}>
      {!inPanel && (
        <Heading
          id={`${filterId}-heading`}
          as="h2"
          size="h4"
          align="left"
          className="text-[26px] leading-[1.2] text-secondary lg:text-[32px]"
        >
          {copy.reviews.tab}
        </Heading>
      )}
      {reviews.totalCount === 0 ? (
        <p className="mt-6 text-sm leading-6 text-secondary/75">{copy.reviews.nonePublished}</p>
      ) : (
        <>
          <div className={`flex flex-wrap items-center gap-5 ${inPanel ? '' : 'mt-6'}`}>
            {ratingValue !== null ? (
              <strong className="text-[46px] leading-none tracking-tight">
                {reviewCopy.formatRating(ratingValue)}{' '}
                <span className="text-sm font-normal text-secondary/75">/ 5</span>
              </strong>
            ) : null}
            <div className="space-y-2">
              {ratingValue !== null ? (
                <RatingStars value={ratingValue} label={reviewCopy.ratingLabel(ratingValue)} />
              ) : null}
              <p className="text-xs text-secondary/75">{copy.reviews.patientCount(directory.publishedCount)}</p>
            </div>
          </div>
          {reviews.items.some((review) => review.kind === 'text') ||
          visible.some((review) => review.kind === 'text') ? (
            <p className="mt-3 text-xs text-secondary/75">{reviewCopy.originalWording}</p>
          ) : null}
          {!reviews.items.length ? (
            <p className="mt-8 text-sm leading-6 text-secondary/75">{copy.reviews.unavailable}</p>
          ) : (
            <div className="mt-8">
              {partial ? (
                <p role="note" aria-label={copy.reviews.availability} className="mb-2 text-sm text-foreground/75">
                  {copy.reviews.loaded(reviews.items.length, reviews.totalCount)}
                </p>
              ) : null}
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-secondary/75"
                />
                <Input
                  ref={searchRef}
                  type="search"
                  aria-label={copy.reviews.search}
                  aria-description={copy.reviews.searchHint}
                  placeholder={copy.locale === 'de' ? copy.reviews.search : copy.reviews.searchHint}
                  value={query}
                  maxLength={500}
                  onChange={(event) => update({ query: event.target.value })}
                  className="h-12 appearance-none rounded-full bg-transparent pr-12 pl-11 text-sm font-normal text-ellipsis shadow-none placeholder:text-xs placeholder:tracking-[-0.025em] placeholder:text-foreground/65 placeholder-shown:pr-4 sm:placeholder:text-[13px] sm:placeholder:tracking-normal [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    shape="pill"
                    className="absolute top-0.5 right-1 size-11 text-foreground hover:bg-transparent hover:text-foreground"
                    aria-label={copy.directory.clearSearch}
                    onClick={() => {
                      update({ query: '' })
                      searchRef.current?.focus({ preventScroll: true })
                    }}
                  >
                    <X aria-hidden="true" strokeWidth={1.7} className="size-4" />
                  </Button>
                )}
              </div>
              <ReviewFilters
                navigation={navigation}
                doctorsByTreatment={reviews.doctorsByTreatment}
                doctor={doctor}
                treatment={treatment}
                rating={rating}
                sort={sort}
                onDoctor={(value) => update({ doctor: value })}
                onTreatment={(value, clearDoctor) =>
                  update({ treatment: value, doctor: clearDoctor ? 'all' : doctor }, clearDoctor)
                }
                onRating={(value) => update({ rating: value })}
                onSort={(value) => update({ sort: value })}
              />
              {doctorCleared ? (
                <p role="status" className="mt-3 max-w-[76ch] text-xs leading-relaxed text-secondary/75">
                  {copy.reviews.doctorFilterCleared}
                </p>
              ) : null}
              <p
                ref={focusPageResults}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                className="mt-4 mb-4 text-[11px] leading-relaxed text-foreground/75 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {pending && !visible.length
                  ? copy.reviews.loading
                  : failed && !visible.length
                    ? copy.reviews.unavailable
                    : total
                      ? inPanel
                        ? copy.reviews.patientCount(total)
                        : copy.reviews.loadedRange(start + 1, start + visible.length, total)
                      : copy.reviews.noMatching}
              </p>
              {visible.map((review) => (
                <ReviewEntry
                  key={review.id}
                  review={review}
                  navigation={navigation}
                  reporting={reporting}
                  responseOpen={responses.has(review.id)}
                  onResponseToggle={(open) => {
                    setResponses((previous) => {
                      if (previous.has(review.id) === open) return previous
                      const next = new Set(previous)
                      if (open) next.add(review.id)
                      else next.delete(review.id)
                      return next
                    })
                  }}
                />
              ))}
              {inPanel && (
                <p
                  ref={appendStatusRef}
                  tabIndex={-1}
                  role="status"
                  className="text-xs text-foreground/75 outline-none focus-visible:ring-2 focus-visible:ring-ring [&:empty]:sr-only"
                >
                  {failed
                    ? copy.reviews.unavailable
                    : pending
                      ? copy.reviews.loading
                      : directory.page > 1
                        ? copy.reviews.loaded(visible.length, total)
                        : null}
                </p>
              )}
              {failed ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 rounded-full"
                    onClick={() => {
                      focusFeedback()
                      directory.retry()
                    }}
                  >
                    {copy.retry}
                  </Button>
                </>
              ) : pending ? null : !visible.length ? (
                <Button type="button" variant="secondary" className="min-h-11 rounded-full" onClick={reset}>
                  {copy.reviews.clearFilters}
                </Button>
              ) : inPanel ? (
                loadPage &&
                directory.page < pageCount && (
                  <LoadMoreReviews
                    onMore={(manual) => {
                      if (manual) focusFeedback()
                      directory.navigate(directory.page + 1)
                    }}
                  />
                )
              ) : (
                <ClinicProfilePagination
                  page={directory.page}
                  pageCount={pageCount}
                  label={copy.reviews.pages}
                  onChange={changePage}
                />
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
