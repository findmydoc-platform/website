import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import { Container } from '@/components/molecules/Container'
import { Header } from '@/components/templates/Header/Component'
import {
  PublicAccountMenu,
  type PublicAccountMenuLinks,
  type PublicAccountMenuState,
} from '@/components/templates/Header/PublicAccountMenu'
import { FavoriteClinicsList } from './FavoriteClinicsList.client'
import type { FavoriteClinicListItem } from '@/features/favorites/server'
import type { FavoriteClinicButtonApi } from '@/features/favorites/FavoriteClinicButton'
import { getStoryImageSrc, storyPortraits } from '@/stories/fixtures/assets'
import { clinicMedia } from '@/stories/fixtures/listings'
import { normalizeHeaderNavItems } from '@/utilities/normalizeNavItems'
import { headerDataWithSubmenus } from '@/stories/fixtures/siteNavigation'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const navItems = normalizeHeaderNavItems(headerDataWithSubmenus)

const patientState: PublicAccountMenuState = {
  avatarUrl: getStoryImageSrc(storyPortraits.accountMenuAvatar),
  displayName: 'Mina Patel',
  email: 'mina.patel@example.com',
  kind: 'patient',
}

const patientLinks: Partial<PublicAccountMenuLinks> = {
  dashboard: null,
  favorites: null,
  profile: null,
  signOut: '/logout',
}

const savedClinicItems: FavoriteClinicListItem[] = [
  {
    favoriteId: 1001,
    clinicId: 501,
    name: 'Berlin University Hospital',
    href: '/clinics/berlin-university-hospital',
    location: 'Berlin, Germany',
    media: clinicMedia.consultation,
    verification: {
      variant: 'gold',
    },
    ratingValue: 4.8,
  },
  {
    favoriteId: 1002,
    clinicId: 502,
    name: 'Munich Medical Center',
    href: '/clinics/munich-medical-center',
    location: 'Munich, Germany',
    media: clinicMedia.lobby,
    verification: {
      variant: 'silver',
    },
    ratingValue: 4.6,
  },
  {
    favoriteId: 1003,
    clinicId: 503,
    name: 'Istanbul Ortopedi Merkezi',
    href: '/clinics/istanbul-ortopedi-merkezi',
    location: 'Istanbul, Türkiye',
    media: clinicMedia.hospitalCorridor,
    verification: {
      variant: 'bronze',
    },
    ratingValue: 4.7,
  },
]

const longContentClinicItems: FavoriteClinicListItem[] = [
  {
    favoriteId: 1101,
    clinicId: 601,
    name: 'International Center for Advanced Orthopedic and Reconstructive Medicine Berlin Mitte',
    href: '/clinics/international-center-advanced-orthopedic-reconstructive-medicine-berlin-mitte',
    location: 'Invalidenstrasse 117, Berlin Mitte, Germany, near central station and university campus',
    media: clinicMedia.consultation,
    verification: {
      variant: 'gold',
    },
    ratingValue: 4.9,
  },
  {
    favoriteId: 1102,
    clinicId: 602,
    name: 'Munich Regenerative Medicine and Sports Injury Center',
    href: '/clinics/munich-regenerative-medicine-sports-injury-center',
    location: 'Maxvorstadt, Munich, Germany',
    media: clinicMedia.lobby,
    verification: {
      variant: 'silver',
    },
    ratingValue: 4.5,
  },
]

const noRatingClinicItems: FavoriteClinicListItem[] = [
  {
    favoriteId: 1201,
    clinicId: 701,
    name: 'Hamburg Specialist Clinic',
    href: '/clinics/hamburg-specialist-clinic',
    location: 'Hamburg, Germany',
    media: clinicMedia.hospitalCorridor,
    verification: {
      variant: 'bronze',
    },
  },
]

function PatientFavoritesFrame({
  favoriteApi,
  items,
  locale = 'en',
}: {
  favoriteApi?: FavoriteClinicButtonApi
  items: FavoriteClinicListItem[]
  locale?: 'de' | 'en'
}) {
  return (
    <>
      <Header
        navItems={navItems}
        rightActions={<PublicAccountMenu links={patientLinks} state={patientState} />}
        showPreviewBadge={false}
      />
      <main className="bg-muted/30 py-8 sm:py-12 lg:py-14">
        <Container>
          <FavoriteClinicsList
            favoriteApi={favoriteApi}
            initialItems={items}
            locale={locale}
            messages={(locale === 'de' ? germanMessages : englishMessages).website.savedClinics}
          />
        </Container>
      </main>
    </>
  )
}

const pendingRemoveApi: FavoriteClinicButtonApi = {
  deleteFavorite: () => new Promise<void>(() => {}),
}

const successfulRemoveApi: FavoriteClinicButtonApi = {
  deleteFavorite: () => Promise.resolve(),
}

const failedRemoveApi: FavoriteClinicButtonApi = {
  deleteFavorite: () => Promise.reject(new Error('We could not remove this clinic. Please try again.')),
}

const offlineFavoriteApi: FavoriteClinicButtonApi = {
  createFavorite: () => Promise.reject(new Error('Favorite create calls must be stubbed per story.')),
  deleteFavorite: () => Promise.reject(new Error('Favorite delete calls must be stubbed per story.')),
  findExistingFavoriteId: () => Promise.resolve(null),
}

const meta = {
  title: 'Domain/Patient/Organisms/FavoriteClinicsList',
  component: FavoriteClinicsList,
  args: {
    favoriteApi: offlineFavoriteApi,
    initialItems: [],
    messages: englishMessages.website.savedClinics,
  },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: 'Patient account surface for reviewing and removing saved clinics.',
      },
    },
  },
  tags: ['autodocs', 'domain:patient', 'layer:organism', 'status:stable', 'used-in:route:/patient/favorites'],
} satisfies Meta<typeof FavoriteClinicsList>

export default meta

type Story = StoryObj<typeof meta>

export const Populated: Story = {
  args: {
    initialItems: savedClinicItems,
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    const list = canvas.getByRole('list')
    await expect(canvas.getByRole('heading', { level: 1 })).toBeInTheDocument()
    await expect(list).toHaveAccessibleName()
    await expect(within(list).getAllByRole('article')).toHaveLength(3)
    await expect(canvas.getByRole('link', { name: 'View details for Berlin University Hospital' })).toHaveAttribute(
      'href',
      '/clinics/berlin-university-hospital',
    )
  },
}

export const Empty: Story = {
  args: {
    initialItems: [],
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    await expect(canvas.getByRole('heading', { level: 1 })).toBeInTheDocument()
    await expect(canvas.queryByRole('list')).not.toBeInTheDocument()
    await expect(canvas.getByRole('link')).toHaveAttribute('href', '/en/listing-comparison')
  },
}

export const RemovePending: Story = {
  args: {
    favoriteApi: pendingRemoveApi,
    initialItems: [savedClinicItems[0] as FavoriteClinicListItem],
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    await userEvent.click(canvas.getByRole('button', { name: 'Remove Berlin University Hospital from saved clinics' }))
    await expect(
      canvas.getByRole('button', { name: 'Removing Berlin University Hospital from saved clinics' }),
    ).toBeDisabled()
    await expect(canvas.getByRole('list')).toBeInTheDocument()
  },
}

export const RemoveError: Story = {
  args: {
    favoriteApi: failedRemoveApi,
    initialItems: [savedClinicItems[0] as FavoriteClinicListItem],
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    await userEvent.click(canvas.getByRole('button', { name: 'Remove Berlin University Hospital from saved clinics' }))
    const clinic = canvas.getByRole('article')
    await waitFor(() => expect(clinic.querySelector('[aria-live="polite"]')).not.toBeEmptyDOMElement())
    await expect(within(clinic).getByRole('button')).toBeEnabled()
    await expect(canvas.getByRole('heading', { name: 'Berlin University Hospital' })).toBeInTheDocument()
  },
}

export const RemoveSuccess: Story = {
  args: {
    favoriteApi: successfulRemoveApi,
    initialItems: savedClinicItems.slice(0, 2),
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    await userEvent.click(canvas.getByRole('button', { name: 'Remove Berlin University Hospital from saved clinics' }))
    await waitFor(() =>
      expect(canvas.queryByRole('heading', { name: 'Berlin University Hospital' })).not.toBeInTheDocument(),
    )
    await expect(canvas.getByRole('status')).toHaveTextContent('Berlin University Hospital')
    await waitFor(() =>
      expect(canvas.getByRole('link', { name: 'View details for Munich Medical Center' })).toHaveFocus(),
    )
  },
}

export const RemoveLastItemSuccess: Story = {
  args: {
    favoriteApi: successfulRemoveApi,
    initialItems: [savedClinicItems[0] as FavoriteClinicListItem],
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    await userEvent.click(canvas.getByRole('button', { name: 'Remove Berlin University Hospital from saved clinics' }))
    await waitFor(() => expect(canvas.queryByRole('list')).not.toBeInTheDocument())
    await expect(canvas.getByRole('status')).toHaveTextContent('Berlin University Hospital')
    await waitFor(() => expect(canvas.getByRole('link', { name: 'Browse clinics' })).toHaveFocus())
  },
}

export const LongClinicContent: Story = {
  args: {
    initialItems: longContentClinicItems,
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    await expect(
      canvas.getByRole('heading', {
        name: 'International Center for Advanced Orthopedic and Reconstructive Medicine Berlin Mitte',
      }),
    ).toBeInTheDocument()
    await expect(
      canvas.getByText('Invalidenstrasse 117, Berlin Mitte, Germany, near central station and university campus'),
    ).toBeInTheDocument()
    await expect(
      canvas.getByRole('button', {
        name: 'Remove International Center for Advanced Orthopedic and Reconstructive Medicine Berlin Mitte from saved clinics',
      }),
    ).toBeInTheDocument()
  },
}

export const NoRating: Story = {
  args: {
    initialItems: noRatingClinicItems,
  },
  render: ({ favoriteApi, initialItems, locale }) => (
    <PatientFavoritesFrame favoriteApi={favoriteApi} items={initialItems} locale={locale} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getByRole('main'))

    const row = within(canvas.getByRole('article'))

    await expect(row.getByRole('heading', { name: 'Hamburg Specialist Clinic' })).toBeInTheDocument()
    await expect(row.getByText('Hamburg, Germany')).toBeInTheDocument()
    await expect(row.queryByText(/\b[0-5][.,]\d+\b/)).not.toBeInTheDocument()
  },
}

export const Populated320: Story = withViewportStory(Populated, 'public320', 'Populated / 320')
export const Populated375: Story = withViewportStory(Populated, 'public375', 'Populated / 375')
export const Populated640: Story = withViewportStory(Populated, 'public640', 'Populated / 640')
export const Populated768: Story = withViewportStory(Populated, 'public768', 'Populated / 768')
export const Populated1024: Story = withViewportStory(Populated, 'public1024', 'Populated / 1024')
export const Populated1280: Story = withViewportStory(Populated, 'public1280', 'Populated / 1280')
export const Populated320Short: Story = withViewportStory(Populated, 'public320Short', 'Populated / 320 short')
export const Populated375Short: Story = withViewportStory(Populated, 'public375Short', 'Populated / 375 short')
export const Empty320: Story = withViewportStory(Empty, 'public320', 'Empty / 320')
export const Empty375: Story = withViewportStory(Empty, 'public375', 'Empty / 375')
export const Empty640: Story = withViewportStory(Empty, 'public640', 'Empty / 640')
export const Empty768: Story = withViewportStory(Empty, 'public768', 'Empty / 768')
export const Empty1024: Story = withViewportStory(Empty, 'public1024', 'Empty / 1024')
export const Empty1280: Story = withViewportStory(Empty, 'public1280', 'Empty / 1280')
export const Empty320Short: Story = withViewportStory(Empty, 'public320Short', 'Empty / 320 short')
export const Empty375Short: Story = withViewportStory(Empty, 'public375Short', 'Empty / 375 short')
export const RemovePending320: Story = withViewportStory(RemovePending, 'public320', 'Remove pending / 320')
export const RemoveError1280: Story = withViewportStory(RemoveError, 'public1280', 'Remove error / 1280')
export const RemoveSuccess320: Story = withViewportStory(RemoveSuccess, 'public320', 'Remove success / 320')
export const RemoveLastItemSuccess320: Story = withViewportStory(
  RemoveLastItemSuccess,
  'public320',
  'Remove last item success / 320',
)
export const LongClinicContent320: Story = withViewportStory(
  LongClinicContent,
  'public320',
  'Long clinic content / 320',
)
export const LongClinicContent1280: Story = withViewportStory(
  LongClinicContent,
  'public1280',
  'Long clinic content / 1280',
)
export const NoRating320: Story = withViewportStory(NoRating, 'public320', 'No rating / 320')

export const GermanLongClinicContent320: Story = {
  ...withViewportStory(LongClinicContent, 'public320', 'German long clinic content / 320'),
  args: { initialItems: longContentClinicItems, locale: 'de' },
  play: async ({ canvasElement }) => {
    const main = within(within(canvasElement).getByRole('main'))
    await expect(main.getAllByRole('article')).toHaveLength(2)
    await expect(main.getByRole('link', { name: 'Kliniken entdecken' })).toHaveAttribute('href', '/listing-comparison')
  },
}
