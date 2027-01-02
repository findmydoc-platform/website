import { ClinicProfileCopyContext } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { getClinicProfileCopy } from '@/stories/fixtures/clinicProfileCopy'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { useRef } from 'react'
import type { ClinicReviewPage } from '@/features/clinicDetail/contracts'
import { ClinicProfile } from '@/components/organisms/ClinicProfile/ClinicProfile'
import { clinicDetailFixture, clinicDetailModeratedReviewsFixture } from '@/stories/fixtures/clinicDetail'
import { ClinicProfileReviews } from './ClinicProfileReviews'

const reviewItems = Array.from({ length: 8 }, (_, index) => ({
  id: `review-${index}`,
  kind: 'text' as const,
  authorName: `Patient ${index + 1}`,
  reviewDate: `2026-01-${String(20 - index).padStart(2, '0')}T12:00:00.000Z`,
  ratingValue: index === 0 ? 4 : 5,
  comment: index === 0 ? 'A distinctive test review about preparation.' : `Test review ${index + 1}.`,
  ...(index === 0
    ? { response: { body: 'A test response from the clinic.', clinicName: 'Test clinic', approvedAt: '2026-02-01' } }
    : {}),
}))

const meta = {
  title: 'Domain/Clinic/Organisms/ClinicProfileReviews',
  component: ClinicProfileReviews,
  args: { ratingValue: 4.8, reviews: { totalCount: 12, items: reviewItems, hasMore: true } },
  decorators: [
    (Story) => (
      <ClinicProfileCopyContext.Provider value={getClinicProfileCopy('en')}>
        <Story />
      </ClinicProfileCopyContext.Provider>
    ),
  ],
  render: (args) => (
    <ClinicProfile
      data={{
        ...clinicDetailFixture,
        trust: { ...clinicDetailFixture.trust, reviewCount: args.reviews.totalCount, ratingValue: args.ratingValue },
      }}
      favorite={{ isPatient: true, saved: false, onToggle: () => {}, onSignIn: () => {} }}
      share={{ url: 'https://example.test/clinic', onCopy: async () => {} }}
      map={{ allowed: false }}
    >
      <ClinicProfileReviews {...args} />
    </ClinicProfile>
  ),
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs', 'domain:clinic', 'layer:organism', 'status:stable', 'used-in:route:/clinics/[slug]'],
} satisfies Meta<typeof ClinicProfileReviews>
export default meta
type Story = StoryObj<typeof meta>

export const BrowseLoadedReviews: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const availability = canvas.getByRole('note', { name: 'Review availability' })
    await expect(availability).toBeVisible()
    await expect(availability.textContent?.match(/\d+/g)?.map(Number)).toEqual([
      args.reviews.items.length,
      args.reviews.totalCount,
    ])
    await expect(await canvas.findByText('A distinctive test review about preparation.')).toBeVisible()
    await expect(canvas.queryByText('Test review 8.')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByText('Read the clinic’s response'))
    await expect(canvas.getByText('A test response from the clinic.')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Next page' }))
    await expect(canvas.getByText('Test review 8.')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search reviews' }), 'distinctive')
    await expect(await canvas.findByText('A distinctive test review about preparation.')).toBeVisible()
    await expect(canvas.getByText('A test response from the clinic.')).toBeVisible()
    await expect(canvas.queryByText('Test review 8.')).not.toBeInTheDocument()
  },
}

export const FilterAndReset: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const search = canvas.getByRole('searchbox', { name: 'Search reviews' })
    await userEvent.type(search, 'no matching test review')
    await expect(canvas.queryByRole('article')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('button', { name: 'Clear filters' }))
    await expect(search).toHaveFocus()
    await expect(search).toHaveValue('')
    await expect(await canvas.findByText('A distinctive test review about preparation.')).toBeVisible()
  },
}

export const RatingAndSort: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const toggle = canvas.queryByRole('button', { name: 'Filters' })
    if (toggle) await userEvent.click(toggle)
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Filter reviews by rating' }), '4')
    await expect(await canvas.findByText('A distinctive test review about preparation.')).toBeVisible()
    await expect(canvas.queryByText('Test review 2.')).not.toBeInTheDocument()
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Filter reviews by rating' }), 'all')
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Sort reviews' }), 'highest')
    await expect(canvas.queryByText('A distinctive test review about preparation.')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('button', { name: 'Next page' }))
    await expect(await canvas.findByText('A distinctive test review about preparation.')).toBeVisible()
  },
}

export const Moderated: Story = {
  args: { ratingValue: 4.3, reviews: clinicDetailModeratedReviewsFixture.reviews },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const [placeholder, redacted] = args.reviews.items
    if (
      !placeholder ||
      placeholder.kind !== 'placeholder' ||
      !redacted ||
      redacted.kind !== 'text' ||
      !redacted.notice ||
      !redacted.response
    )
      throw new Error('Invalid review fixture')
    const placeholderReview = canvas.getByText(placeholder.authorName!).closest('article')!
    const placeholderNotice = within(placeholderReview).getByRole('note')
    await expect(canvas.getByText(redacted.comment)).toBeVisible()
    const redactedReview = canvas.getByText(redacted.comment).closest('article')!
    const redaction = within(redactedReview).getByRole('note')
    for (const notice of [placeholderNotice, redaction]) {
      await expect(notice).toBeVisible()
      await expect(notice).toHaveAccessibleName(/\S/)
      await expect(notice).toHaveTextContent(/\S/)
    }
    await expect(placeholderNotice.getAttribute('aria-label')).not.toBe(redaction.getAttribute('aria-label'))
    await userEvent.click(canvas.getByText('Read the clinic’s response'))
    await expect(canvas.getByText(redacted.response.body)).toBeVisible()
  },
}

export const NoPublishedReviews: Story = { args: { ratingValue: null, reviews: { totalCount: 0, items: [] } } }
export const PublishedWithoutDisplayableEntries: Story = {
  args: { ratingValue: 4, reviews: { totalCount: 2, items: [], hasMore: true } },
}
export const FullProfile: Story = {}
export const ContinuousReviewPanel: Story = {
  args: { inPanel: true, reviews: { items: reviewItems, totalCount: reviewItems.length } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getAllByRole('article')).toHaveLength(reviewItems.length)
    await expect(canvas.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument()
  },
}

export const PageBeyondPreview: Story = {
  args: {
    reviews: { items: reviewItems.slice(0, 6), totalCount: 19, hasMore: true },
    loadPage: async ({ page }) => ({
      items: [{ ...reviewItems[0]!, id: '19', comment: `Older review from page ${page}.` }],
      page,
      totalCount: 19,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Page 4' }))
    await expect(await canvas.findByText('Older review from page 4.')).toBeVisible()
    await expect(canvasElement.ownerDocument.activeElement).toHaveAttribute('role', 'status')
    await expect(canvas.getAllByRole('article')).toHaveLength(1)
  },
}

function SlowReviewSearch() {
  const delayed = useRef<((page: ClinicReviewPage) => void) | undefined>(undefined)
  const failed = useRef(false)
  return (
    <ClinicProfileReviews
      ratingValue={4}
      reviews={{ items: reviewItems.slice(0, 6), totalCount: 19, hasMore: true }}
      loadPage={async ({ sort }) => {
        if (sort === 'highest')
          return new Promise<ClinicReviewPage>((resolve) => {
            delayed.current = resolve
          })
        if (!failed.current) {
          failed.current = true
          throw new Error('Review request failed.')
        }
        const current = { items: [reviewItems[0]!], totalCount: 1, page: 1 }
        queueMicrotask(() => delayed.current?.({ ...current, items: [reviewItems[1]!] }))
        return current
      }}
    />
  )
}

export const RetryLatestSearch: Story = {
  render: () => <SlowReviewSearch />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const sort = canvas.getByRole('combobox', { name: 'Sort reviews' })
    await userEvent.selectOptions(sort, 'highest')
    await expect(canvas.queryByRole('article')).not.toBeInTheDocument()
    await userEvent.selectOptions(sort, 'lowest')
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }))
    await expect(await canvas.findByText(reviewItems[0]!.comment)).toBeVisible()
    await expect(canvas.queryByText(reviewItems[1]!.comment)).not.toBeInTheDocument()
    await expect(sort).toHaveValue('lowest')
    await expect(canvas.getByRole('status')).toHaveFocus()
  },
}

const directoryNavigation = {
  doctors: [
    { id: '1', name: 'Dr Ada Fraser' },
    { id: '2', name: 'Dr Nathan Walsh' },
  ],
  treatments: [
    { id: '10', name: 'Ultrasound', doctorIds: ['1'] },
    { id: '20', name: 'Cardiac magnetic resonance imaging for complex congenital heart disease', doctorIds: ['2'] },
  ],
  openDetail: () => {},
}

export const FilterOlderReviews: Story = {
  args: {
    navigation: directoryNavigation,
    reviews: {
      totalCount: 19,
      items: Array.from({ length: 19 }, (_, index) => ({
        id: String(index),
        kind: 'text',
        reviewDate: `2026-03-${String(20 - index).padStart(2, '0')}T12:00:00.000Z`,
        ratingValue: index === 18 ? 3 : 5,
        comment: index === 18 ? 'The follow-up helped.' : `Preparation ${index + 1}.`,
        treatment: { id: index === 18 ? '20' : '10' },
        doctor: { id: index === 18 ? '2' : '1' },
      })),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const toggle = canvas.queryByRole('button', { name: 'Filters' })
    if (toggle) await userEvent.click(toggle)
    const doctor = canvas.getByRole('combobox', { name: 'Filter reviews by doctor' })
    await userEvent.selectOptions(doctor, '2')
    await expect(canvas.getByText('The follow-up helped.')).toBeVisible()
    await expect(canvas.getAllByRole('article')).toHaveLength(1)
    await userEvent.selectOptions(doctor, 'all')
    const treatment = canvas.getByRole('combobox', { name: 'Filter reviews by treatment' })
    await userEvent.selectOptions(treatment, '20')
    await expect(canvas.getByText('The follow-up helped.')).toBeVisible()
    await expect(canvas.getAllByRole('article')).toHaveLength(1)
    await expect(within(doctor).getAllByRole('option')).toHaveLength(2)
    await userEvent.selectOptions(doctor, '2')
    if (toggle) await userEvent.click(toggle)
    const active = canvas.getByRole('list', { name: 'Active review filters' })
    await expect(active).toHaveTextContent('Dr Nathan Walsh')
    await expect(active).toHaveTextContent('Cardiac magnetic resonance')
    if (toggle) await userEvent.click(toggle)
    await userEvent.selectOptions(treatment, '10')
    await expect(doctor).toHaveValue('all')
    const cleared = canvas.getByText(getClinicProfileCopy('en').reviews.doctorFilterCleared)
    await userEvent.type(canvas.getByRole('searchbox'), 'preparation')
    await expect(cleared).toBeVisible()
    await userEvent.clear(canvas.getByRole('searchbox'))
    await expect(canvas.getByText('Preparation 1.')).toBeVisible()
    await expect(canvas.queryByText('The follow-up helped.')).not.toBeInTheDocument()
    await userEvent.selectOptions(treatment, 'all')
    await userEvent.type(canvas.getByRole('searchbox'), 'walsh')
    await expect(canvas.getByText('The follow-up helped.')).toBeVisible()
    await expect(canvas.getAllByRole('article')).toHaveLength(1)
  },
}

export const LongReview: Story = {
  args: {
    ratingValue: 5,
    reviews: {
      totalCount: 1,
      items: [
        {
          ...reviewItems[0]!,
          authorName: 'A patient with a particularly long display name that needs to wrap safely',
          comment: 'Detailed feedback '.repeat(80),
        },
      ],
    },
  },
}

export const AppendUniqueReviews: Story = {
  args: {
    inPanel: true,
    reviews: { items: reviewItems.slice(0, 6), totalCount: 8, hasMore: true },
    loadPage: async ({ page }) => ({ page, items: reviewItems.slice(5), totalCount: 8 }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const more = canvas.queryByRole('button', { name: getClinicProfileCopy('en').review.showMore })
    if (more) await userEvent.click(more)
    await expect(await canvas.findByText('Test review 8.')).toBeVisible()
    await expect(canvas.getAllByRole('article')).toHaveLength(8)
  },
}

export const WithdrawnReviewDuringPagination: Story = {
  args: {
    inPanel: true,
    reviews: { items: reviewItems.slice(0, 6), totalCount: 8, hasMore: true },
    reporting: { loginHref: '/login', submit: async () => 'received' },
    loadPage: async ({ page }) => {
      if (page === 2) return { page, items: reviewItems.slice(7), totalCount: 7 }
      if (page !== 1) throw new Error('Unexpected review page.')
      await new Promise((resolve) => setTimeout(resolve, 300))
      return { page, items: reviewItems.slice(1, 7), totalCount: 7 }
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const copy = getClinicProfileCopy('en')
    const retained = canvas.getAllByRole('article')[5]!
    await userEvent.click(within(retained).getByRole('button', { name: copy.review.report.open }))
    const reason = within(retained).getByRole('textbox')
    await userEvent.type(reason, 'Please check this review.')
    const more = canvas.queryByRole('button', { name: copy.review.showMore })
    if (more) await userEvent.click(more)
    await expect(await canvas.findByText('Test review 8.')).toBeVisible()
    await expect(canvas.getByText('Test review 7.')).toBeVisible()
    await expect(canvas.queryByText(reviewItems[0]!.comment)).not.toBeInTheDocument()
    await expect(canvas.getAllByRole('article')).toHaveLength(7)
    await expect(canvas.getAllByText(copy.reviews.patientCount(7))).toHaveLength(2)
    await expect(reason).toBeVisible()
    await expect(reason).toHaveValue('Please check this review.')
    if (more) await expect(canvasElement.ownerDocument.activeElement).toHaveAttribute('role', 'status')
  },
}

export const DebouncedSearch: Story = {
  args: {
    loadPage: fn(async () => ({ page: 1, totalCount: 1, items: reviewItems.slice(0, 1) })),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const input = canvas.getByRole('searchbox')
    await userEvent.type(input, 'test')
    await expect(args.loadPage).not.toHaveBeenCalled()
    await waitFor(() => expect(args.loadPage).toHaveBeenCalledTimes(1))
    await expect(args.loadPage).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'test' }),
      expect.any(AbortSignal),
    )
    await userEvent.type(input, 's')
    await expect(args.loadPage).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'test' }),
      expect.objectContaining({ aborted: true }),
    )
    await waitFor(() => expect(args.loadPage).toHaveBeenCalledTimes(2))
    await expect(input).toHaveFocus()
  },
}
