'use client'

import * as React from 'react'
import { ChevronDown, ChevronsUpDown, Search, SlidersHorizontal } from 'lucide-react'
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
} from '@/features/clinicDetail/contracts'
import { useClinicProfileCopy } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import type { ClinicReviewsCopy } from '@/features/clinicDetail/reviewsCopy'
import { ReviewReportForm, type ReviewReporting } from './ReviewReportForm'
import motion from './ClinicProfileReviews.module.css'

const PAGE_SIZE = 6

function getReviewNoticeText(review: ClinicDetailReview, reviewCopy: ClinicReviewsCopy): string | undefined {
  if (review.kind === 'placeholder') return reviewCopy.moderationPlaceholder
  if (review.notice?.kind === 'context') return review.notice.text
  if (review.notice?.kind === 'redaction') return reviewCopy.moderationRedaction
}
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
  treatments: readonly ReviewDetailTarget[]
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
}: {
  review: ClinicDetailReview
  preview?: boolean
  navigation?: ClinicReviewNavigation
  reporting?: ReviewReporting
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
            className={`leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-line text-foreground/75 ${preview ? 'text-[13px]' : 'text-sm'}`}
          >
            {review.comment}
          </p>
          {notice ? <ReviewNotice notice={notice} /> : null}
          {review.response && !preview ? (
            <details
              className={`${motion.response} rounded-xl bg-[#f6f9fd] text-xs leading-relaxed text-primary`}
              onToggle={(event) => {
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
                <p className="leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-line">{review.response.body}</p>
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
  navigation?: ClinicReviewNavigation
  reporting?: ReviewReporting
}

export function ClinicProfileReviews({ ratingValue, reviews, navigation, reporting }: ClinicProfileReviewsProps) {
  const copy = useClinicProfileCopy()
  const reviewCopy = copy.review
  const [query, setQuery] = React.useState('')
  const [rating, setRating] = React.useState('all')
  const [sort, setSort] = React.useState('newest')
  const [page, setPage] = React.useState(1)
  const [filtersOpen, setFiltersOpen] = React.useState(false)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const resultsRef = React.useRef<HTMLParagraphElement>(null)
  const pendingPageFocus = React.useRef<number | null>(null)
  const resultMotion = React.useRef<Animation | undefined>(undefined)
  const cancelFilterMotionOnDetach = React.useCallback((results: HTMLElement | null) => {
    if (results) return () => resultMotion.current?.cancel()
  }, [])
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
  const watchFilterViewport = React.useCallback((ratingFilter: HTMLSelectElement | null) => {
    if (!ratingFilter) return
    const mobile = window.matchMedia('(max-width: 639px)')
    const keepFocusedFilterVisible = () => {
      if (mobile.matches && document.activeElement === ratingFilter) setFiltersOpen(true)
    }
    mobile.addEventListener('change', keepFocusedFilterVisible)
    return () => mobile.removeEventListener('change', keepFocusedFilterVisible)
  }, [])
  const results = React.useMemo(() => {
    const term = query.trim().toLocaleLowerCase(copy.locale)
    return reviews.items
      .filter((review) => {
        const publicText = [
          review.authorName,
          review.kind === 'text' ? review.comment : '',
          getReviewNoticeText(review, reviewCopy),
        ]
          .filter(Boolean)
          .join(' ')
        return (
          (rating === 'all' || review.ratingValue === Number(rating)) &&
          publicText.toLocaleLowerCase(copy.locale).includes(term)
        )
      })
      .sort((a, b) =>
        sort === 'highest'
          ? b.ratingValue - a.ratingValue
          : sort === 'lowest'
            ? a.ratingValue - b.ratingValue
            : b.reviewDate.localeCompare(a.reviewDate),
      )
  }, [copy.locale, query, rating, reviewCopy, reviews.items, sort])
  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const focusPageResults = React.useCallback(
    (region: HTMLParagraphElement | null) => {
      resultsRef.current = region
      if (!region || pendingPageFocus.current !== currentPage) return
      pendingPageFocus.current = null
      region.focus()
    },
    [currentPage],
  )
  const start = (currentPage - 1) * PAGE_SIZE
  const visible = results.slice(start, start + PAGE_SIZE)
  const partial = reviews.totalCount > reviews.items.length || reviews.hasMore === true
  const changePage = (next: number) => {
    pendingPageFocus.current = next
    setPage(next)
  }
  const reset = () => {
    setQuery('')
    setRating('all')
    setSort('newest')
    setPage(1)
    confirmFilter()
    searchRef.current?.focus({ preventScroll: true })
  }

  return (
    <section ref={cancelFilterMotionOnDetach} aria-labelledby={`${filterId}-heading`}>
      <Heading id={`${filterId}-heading`} as="h2" size="h4" align="left" className="text-secondary">
        {copy.reviews.tab}
      </Heading>
      {reviews.totalCount === 0 ? (
        <p className="mt-6 text-sm leading-6 text-secondary/75">{copy.reviews.nonePublished}</p>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-5">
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
              <p className="text-xs text-secondary/75">{copy.reviews.patientCount(reviews.totalCount)}</p>
            </div>
          </div>
          {reviews.items.some((review) => review.kind === 'text') ? (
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
                  placeholder={copy.reviews.search}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setPage(1)
                    resultMotion.current?.cancel()
                  }}
                  className="h-12 appearance-none rounded-full bg-transparent pl-11 text-sm font-normal shadow-none placeholder:text-foreground/65"
                />
              </div>
              <div className="mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-3 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  className="col-start-1 row-start-1 min-h-12 gap-1.5 rounded-full bg-transparent font-normal text-secondary hover:bg-transparent motion-reduce:transition-none sm:hidden"
                  aria-expanded={filtersOpen}
                  aria-controls={`${filterId}-rating`}
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  <SlidersHorizontal aria-hidden="true" className="size-4" /> {copy.listing.filters}
                  {rating !== 'all' ? ` (${copy.number(1)})` : ''}
                </Button>
                <label
                  id={`${filterId}-rating`}
                  className={`${filtersOpen ? 'block' : 'hidden'} relative col-span-2 text-left text-xs font-normal text-secondary/75 sm:col-span-1 sm:block`}
                >
                  {copy.trust.rating}
                  <select
                    ref={watchFilterViewport}
                    aria-label={copy.reviews.filterRating}
                    className="mt-2 block h-12 w-full appearance-none rounded-full border border-input bg-transparent pr-9 pl-4 text-[13px] font-normal text-secondary focus-visible:ring-2 focus-visible:ring-ring"
                    value={rating}
                    onChange={(event) => {
                      setRating(event.target.value)
                      setPage(1)
                      confirmFilter()
                    }}
                  >
                    <option value="all">{copy.reviews.allRatings}</option>
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value} value={value}>
                        {copy.reviews.stars(value)}
                      </option>
                    ))}
                  </select>
                  <ChevronsUpDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-4 bottom-4 size-4 text-secondary"
                  />
                </label>
                <label className="relative col-start-2 row-start-1 text-left text-xs font-normal text-secondary/75 sm:col-auto sm:row-auto">
                  <span className="sr-only sm:not-sr-only">{copy.reviews.sortBy}</span>
                  <select
                    aria-label={copy.reviews.sort}
                    className="block h-12 w-full appearance-none rounded-full border border-input bg-transparent pr-9 pl-4 text-[13px] font-normal text-secondary focus-visible:ring-2 focus-visible:ring-ring sm:mt-2"
                    value={sort}
                    onChange={(event) => {
                      setSort(event.target.value)
                      setPage(1)
                      confirmFilter()
                    }}
                  >
                    <option value="newest">{copy.reviews.recent}</option>
                    <option value="highest">{copy.listing.highestRated}</option>
                    <option value="lowest">{copy.reviews.lowestRated}</option>
                  </select>
                  <ChevronsUpDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-4 bottom-4 size-4 text-secondary"
                  />
                </label>
              </div>
              <p
                ref={focusPageResults}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                className="mt-4 mb-4 text-[11px] leading-relaxed text-foreground/75 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {results.length
                  ? copy.reviews.loadedRange(start + 1, start + visible.length, results.length)
                  : copy.reviews.noMatching}
              </p>
              {visible.length ? (
                visible.map((review) => (
                  <ReviewEntry key={review.id} review={review} navigation={navigation} reporting={reporting} />
                ))
              ) : (
                <Button type="button" variant="secondary" className="min-h-11 rounded-full" onClick={reset}>
                  {copy.reviews.clearFilters}
                </Button>
              )}
              <ClinicProfilePagination
                page={currentPage}
                pageCount={pageCount}
                label={copy.reviews.pages}
                onChange={changePage}
              />
            </div>
          )}
        </>
      )}
    </section>
  )
}
