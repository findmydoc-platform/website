import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import { LandingCategories } from '@/components/organisms/Landing'
import { clinicCategoriesData, clinicCategoryFeaturedIds, clinicCategoryItems } from '@/stories/fixtures/listings'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const meta = {
  title: 'Domain/Landing/Organisms/LandingCategories',
  component: LandingCategories,
  parameters: {
    layout: 'fullscreen',
  },
  tags: ['autodocs', 'domain:landing', 'layer:organism', 'status:stable', 'used-in:block:landing-categories'],
  args: {
    title: 'Our Categories',
    description: 'Browse clinic specialties and discover the right treatment.',
    categories: clinicCategoriesData,
    items: clinicCategoryItems,
    featuredIds: clinicCategoryFeaturedIds,
  },
} satisfies Meta<typeof LandingCategories>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const ViewAllClinicsHover: Story = {
  play: async ({ canvasElement, loaded }) => {
    const canvas = within(canvasElement)

    const cta = canvas.getByRole('link', { name: 'View all clinics' })
    await expect(cta).toHaveAttribute('href', '/listing-comparison')

    const browser = canvasElement.ownerDocument.defaultView!
    const nativeBrowserInput = loaded.nativeBrowserInput as
      { hover: (target: HTMLElement) => Promise<void> } | undefined
    await nativeBrowserInput?.hover(canvas.getByRole('heading', { name: 'Our Categories' }))
    if (nativeBrowserInput) expect(cta.matches(':hover')).toBe(false)
    const initialColor = browser.getComputedStyle(cta).color

    if (nativeBrowserInput) await nativeBrowserInput.hover(cta)
    else await userEvent.hover(cta)
    await expect(cta).toBeVisible()
    if (nativeBrowserInput) {
      await waitFor(() => expect(cta.matches(':hover')).toBe(true))
      await waitFor(() => expect(browser.getComputedStyle(cta).color).not.toBe(initialColor))
    }
  },
}

export const CategorySwitchScramble: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    const eyes = clinicCategoriesData.find((category) => category.value === 'eyes')!
    const hair = clinicCategoriesData.find((category) => category.value === 'hair')!
    const eyeCard = clinicCategoryItems.find((item) => item.categories.includes(eyes.value))!
    const hairCards = clinicCategoryItems.filter((item) => item.categories.includes(hair.value))
    const panel = within(canvas.getByRole('tabpanel'))
    const hairTab = canvas.getByRole('tab', { name: hair.label })

    await userEvent.click(canvas.getByRole('tab', { name: eyes.label }))
    await waitFor(() => expect(panel.getByRole('heading', { name: eyeCard.title })).toBeVisible())
    await userEvent.click(hairTab)

    await expect(hairTab).toHaveAttribute('aria-selected', 'true')
    await expect(panel.queryByRole('heading', { name: eyeCard.title })).not.toBeInTheDocument()
    for (const card of hairCards) {
      await waitFor(() => expect(panel.getByRole('heading', { name: card.title })).toBeVisible())
    }
  },
}

export const CategorySwitchScramble320: Story = withViewportStory(
  CategorySwitchScramble,
  'public320',
  'Category switch scramble / 320',
)
export const CategorySwitchScramble375: Story = withViewportStory(
  CategorySwitchScramble,
  'public375',
  'Category switch scramble / 375',
)
export const CategorySwitchScramble640: Story = withViewportStory(
  CategorySwitchScramble,
  'public640',
  'Category switch scramble / 640',
)
export const CategorySwitchScramble768: Story = withViewportStory(
  CategorySwitchScramble,
  'public768',
  'Category switch scramble / 768',
)
export const CategorySwitchScramble1024: Story = withViewportStory(
  CategorySwitchScramble,
  'public1024',
  'Category switch scramble / 1024',
)
export const CategorySwitchScramble1280: Story = withViewportStory(
  CategorySwitchScramble,
  'public1280',
  'Category switch scramble / 1280',
)

const hairCategory = { label: 'Haarwiederherstellung', value: 'hair' }
const LongLocalizedCategory: Story = {
  args: {
    categories: clinicCategoriesData.map((category) =>
      category.value === hairCategory.value ? hairCategory : category,
    ),
    copy: {
      all: 'Alle',
      filters: 'Fachgebiete',
      viewAll: 'Alle Kliniken durchsuchen',
      moreByCategory: { [hairCategory.value]: 'Kliniken für Haarwiederherstellung entdecken' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('tab', { name: hairCategory.label }))
    const href = `/listing-comparison?specialty=${hairCategory.value}`
    const link = canvas.getAllByRole('link').find((item) => item.getAttribute('href') === href)
    await expect(link).toBeVisible()
    const bounds = link!.getBoundingClientRect()
    const viewport = canvasElement.ownerDocument.documentElement.clientWidth
    const text = canvasElement.ownerDocument.createRange()
    text.selectNodeContents(link!)
    await expect(bounds.height).toBeGreaterThanOrEqual(44)
    await expect(bounds.left).toBeGreaterThanOrEqual(0)
    await expect(bounds.right).toBeLessThanOrEqual(viewport)
    for (const line of text.getClientRects()) {
      await expect(line.left).toBeGreaterThanOrEqual(bounds.left - 1)
      await expect(line.right).toBeLessThanOrEqual(bounds.right + 1)
    }
  },
}

export const LongLocalizedCategory320 = withViewportStory(LongLocalizedCategory, 'public320', 'Long category / 320')
export const LongLocalizedCategory375 = withViewportStory(LongLocalizedCategory, 'public375', 'Long category / 375')
