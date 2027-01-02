import type { Meta, StoryObj } from '@storybook/react-vite'
import { Breadcrumb } from '@/components/molecules/Breadcrumb'
import { userEvent, within, expect } from 'storybook/test'
import { ChevronRight } from 'lucide-react'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const meta = {
  title: 'Shared/Molecules/Breadcrumb',
  component: Breadcrumb,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs', 'domain:shared', 'layer:molecule', 'status:stable', 'used-in:shared'],
} satisfies Meta<typeof Breadcrumb>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Blog', href: '/posts' },
      { label: 'Zahnmedizin', href: '/posts?category=zahnmedizin' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    expect(canvas.getByText('Home')).toBeInTheDocument()
    expect(canvas.getByText('Blog')).toBeInTheDocument()
    expect(canvas.getByText('Zahnmedizin')).toBeInTheDocument()
  },
}

export const TwoLevels: Story = {
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Über uns', href: '/about' },
    ],
  },
}

export const Deep: Story = {
  name: 'Deep Hierarchy (5 levels)',
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Blog', href: '/posts' },
      { label: 'Medizin', href: '/posts?category=medizin' },
      { label: 'Zahnmedizin', href: '/posts?category=zahnmedizin' },
      { label: 'Implantologie', href: '/posts/implantologie' },
    ],
  },
}

export const LightVariant: Story = {
  name: 'Light Variant (on dark background)',
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Blog', href: '/posts' },
      { label: 'Artikel', href: '/posts/artikel' },
    ],
    variant: 'light',
  },
  render: (args) => (
    <div className="bg-secondary p-6">
      <Breadcrumb {...args} />
    </div>
  ),
}

export const CustomSeparator: Story = {
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Produkte', href: '/products' },
      { label: 'Kategorie', href: '/products/category' },
    ],
    separator: '/',
  },
}

export const CustomSeparatorIcon: Story = {
  name: 'Custom Separator (Icon)',
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Docs', href: '/docs' },
      { label: 'Components', href: '/docs/components' },
    ],
    separator: <ChevronRight className="h-3.5 w-3.5" />,
  },
}

export const LongLabels: Story = {
  name: 'Long Labels (Responsive)',
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Blog und Nachrichten', href: '/posts' },
      { label: 'Gesundheit und Medizin', href: '/posts?category=health' },
      { label: 'Orthopädische Rehabilitation nach Sportverletzungen', href: '/posts/ortho' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    const homeLink = canvas.getByRole('link', { name: 'Home' })
    await expect(homeLink).toBeVisible()
    await expect(homeLink).toHaveAttribute('href', '/')
    await userEvent.tab()
    await expect(homeLink).toHaveFocus()
    await expect(
      canvas.getByText('Orthopädische Rehabilitation nach Sportverletzungen', {
        selector: '[aria-current="page"]',
      }),
    ).toBeVisible()

    const page = canvasElement.ownerDocument.documentElement
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth)
  },
}

export const LongLabels320: Story = withViewportStory(LongLabels, 'public320', 'Long labels / 320')
export const LongLabels375: Story = withViewportStory(LongLabels, 'public375', 'Long labels / 375')
export const LongLabels640: Story = withViewportStory(LongLabels, 'public640', 'Long labels / 640')
export const LongLabels768: Story = withViewportStory(LongLabels, 'public768', 'Long labels / 768')
export const LongLabels1024: Story = withViewportStory(LongLabels, 'public1024', 'Long labels / 1024')
export const LongLabels1280: Story = withViewportStory(LongLabels, 'public1280', 'Long labels / 1280')

export const Interactive: Story = {
  name: 'Link hover and keyboard focus',
  args: {
    items: [
      { label: 'Home', href: '/' },
      { label: 'Blog', href: '/posts' },
      { label: 'Artikel', href: '/posts/artikel' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    const homeLink = canvas.getByRole('link', { name: 'Home' })
    const blogLink = canvas.getByRole('link', { name: 'Blog' })

    await userEvent.hover(blogLink)
    await userEvent.unhover(blogLink)
    homeLink.focus()
    await userEvent.tab()
    await expect(blogLink).toHaveFocus()
    await expect(canvas.getByText('Artikel', { selector: '[aria-current="page"]' })).not.toHaveAttribute('href')
  },
}

export const Empty: Story = {
  name: 'Empty (No Items)',
  args: {
    items: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    expect(canvas.queryByRole('navigation')).not.toBeInTheDocument()
  },
}
