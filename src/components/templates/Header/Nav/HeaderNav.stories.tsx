import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
import { HeaderNav } from './index'
import { withMockRouter } from '@/stories/utils/routerDecorator'
import { withViewportStory } from '@/stories/utils/viewportMatrix'
import type { HeaderNavItem } from '@/utilities/normalizeNavItems'

const meta = {
  title: 'Shared/Templates/HeaderNav',
  component: HeaderNav,
  decorators: [withMockRouter],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Navigation bar rendered inside the site header. Supports flat links and optional dropdown submenus on desktop, with accordion behaviour on mobile.',
      },
    },
  },
  tags: ['autodocs', 'domain:shared', 'layer:template', 'status:stable', 'used-in:route:/'],
} satisfies Meta<typeof HeaderNav>

export default meta

type Story = StoryObj<typeof meta>

const defaultNavItems: HeaderNavItem[] = [
  { href: '/clinics', label: 'Clinics', newTab: false },
  { href: '/treatments', label: 'Treatments', newTab: false },
  { href: '/stories', label: 'Stories', newTab: false },
  { href: '/contact', label: 'Contact', newTab: false },
]

const navItemsWithSubs: HeaderNavItem[] = [
  {
    href: '/clinics',
    label: 'Clinics',
    newTab: false,
    subItems: [
      { href: '/clinics', label: 'All Clinics', newTab: false },
      { href: '/clinics/profile-examples', label: 'Profile Examples', newTab: false },
      { href: '/clinics/near-me', label: 'Near Me', newTab: false },
    ],
  },
  {
    href: '/treatments',
    label: 'Treatments',
    newTab: false,
    subItems: [
      { href: '/treatments', label: 'All Treatments', newTab: false },
      { href: '/treatments/dental', label: 'Dental', newTab: false },
      { href: '/treatments/cosmetic', label: 'Cosmetic', newTab: false },
      { href: '/treatments/orthopedic', label: 'Orthopedic', newTab: false },
    ],
  },
  { href: '/stories', label: 'Stories', newTab: false },
  { href: '/contact', label: 'Contact', newTab: false },
]

const manyNavItems: HeaderNavItem[] = [
  { href: '/clinics', label: 'Clinics', newTab: false },
  { href: '/treatments', label: 'Treatments', newTab: false },
  { href: '/specialists', label: 'Specialists', newTab: false },
  { href: '/stories', label: 'Patient Stories', newTab: false },
  { href: '/about', label: 'About Us', newTab: false },
  { href: '/blog', label: 'Blog', newTab: false },
  { href: '/contact', label: 'Contact', newTab: false },
  { href: '/faq', label: 'FAQ', newTab: false },
]

export const Default: Story = {
  args: {
    navItems: defaultNavItems,
  },
}

const emptyBase: Story = {
  args: {
    navItems: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    expect(canvas.queryByRole('button')).not.toBeInTheDocument()
    expect(canvasElement.querySelector('nav[id="header-mobile-navigation"]')).not.toBeInTheDocument()
  },
}

export const Empty: Story = withViewportStory(emptyBase, 'public375', 'Empty navigation / 375')

export const WithSubmenus: Story = {
  args: {
    navItems: navItemsWithSubs,
  },
}

const desktopNeutralSubmenuBase: Story = {
  args: {
    navItems: navItemsWithSubs,
  },
  play: async ({ canvasElement, loaded }) => {
    const canvas = within(canvasElement)
    const nativeBrowserInput = loaded.nativeBrowserInput as
      { hover: (target: HTMLElement) => Promise<void>; keyboard: (input: string) => Promise<void> } | undefined
    const user = nativeBrowserInput ?? userEvent.setup({ document: canvasElement.ownerDocument, delay: null })

    const firstLevelLink = await canvas.findByRole('link', { name: 'Stories' })
    const trigger = await canvas.findByRole('button', { name: 'Clinics' })

    await nativeBrowserInput?.hover(firstLevelLink)
    trigger.focus({ preventScroll: true })
    await expect(trigger).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))

    let activation: MouseEvent | undefined
    if (nativeBrowserInput) {
      trigger.addEventListener(
        'click',
        (event) => {
          activation = event
        },
        { once: true },
      )
    }
    await user.keyboard('{Enter}')
    if (nativeBrowserInput) {
      await expect(activation).toMatchObject({ isTrusted: true, detail: 0 })
    }
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'))

    const submenu = await waitFor(() => canvas.getByRole('list'))
    const submenuItem = await waitFor(() => canvas.getByRole('link', { name: 'All Clinics' }))

    expect(submenu).toBeVisible()
    expect(submenuItem).toBeVisible()

    expect(firstLevelLink).toBeVisible()

    await user.keyboard('{Tab}')
    await expect(submenuItem).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
    await expect(submenuItem).not.toBeInTheDocument()
    await expect(trigger).toHaveFocus()
  },
}

export const DesktopNeutralSubmenu: Story = withViewportStory(
  desktopNeutralSubmenuBase,
  'public1280',
  'Desktop Neutral Submenu',
)

const desktopHoverToleranceBase: Story = {
  args: {
    navItems: navItemsWithSubs,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const firstLevelLink = await canvas.findByRole('link', { name: 'Stories' })
    const trigger = await canvas.findByRole('button', { name: 'Clinics' })
    await fireEvent.pointerOver(trigger, { pointerType: 'mouse' })
    const submenuItem = await canvas.findByRole('link', { name: 'All Clinics' })
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')

    await fireEvent.pointerOut(trigger, { pointerType: 'mouse', relatedTarget: firstLevelLink })
    await expect(submenuItem).toBeVisible()
    await fireEvent.pointerOut(firstLevelLink, { pointerType: 'mouse', relatedTarget: submenuItem })

    const view = canvasElement.ownerDocument.defaultView!
    await new Promise<void>((resolve) => {
      view.setTimeout(() => view.requestAnimationFrame(() => resolve()), 250)
    })
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(submenuItem).toBeVisible()

    await fireEvent.pointerOut(submenuItem, { pointerType: 'mouse', relatedTarget: firstLevelLink })
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
    expect(submenuItem).not.toBeInTheDocument()

    await fireEvent.pointerOver(trigger, { pointerType: 'touch' })
    await fireEvent.pointerOut(trigger, { pointerType: 'touch' })
    await fireEvent.mouseOver(trigger)
    await fireEvent.click(trigger)
    await fireEvent.mouseOut(trigger)
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(canvas.getByRole('link', { name: 'All Clinics' })).toBeVisible()
  },
}

export const DesktopHoverTolerance: Story = withViewportStory(
  desktopHoverToleranceBase,
  'public1280',
  'Desktop Hover Tolerance',
)

const mobileCompactSubmenuBase: Story = {
  args: {
    navItems: navItemsWithSubs,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const menuButton = canvas.getByRole('button', { name: /open menu/i })

    await expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(menuButton)
    await expect(menuButton).toHaveAttribute('aria-expanded', 'true')

    const mobileNav = canvas.getByRole('navigation')
    const mobileCanvas = within(mobileNav)
    const clinicsTrigger = mobileCanvas.getByRole('button', { name: 'Clinics' })

    expect(clinicsTrigger.className).toContain('text-base')
    expect(clinicsTrigger.className).toContain('py-3')
    await expect(clinicsTrigger).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(clinicsTrigger)
    await expect(clinicsTrigger).toHaveAttribute('aria-expanded', 'true')
    expect(mobileCanvas.getByRole('link', { name: 'All Clinics' })).toBeInTheDocument()

    await userEvent.click(clinicsTrigger)
    await expect(clinicsTrigger).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(mobileCanvas.queryByRole('link', { name: 'All Clinics' })).not.toBeInTheDocument())

    await userEvent.click(canvas.getByRole('button', { name: /close menu/i }))
    await waitFor(() => expect(mobileNav).not.toBeInTheDocument())
    await expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  },
}

export const MobileCompactSubmenu: Story = withViewportStory(
  mobileCompactSubmenuBase,
  'public375',
  'Mobile compact submenu / 375',
)

export const MobileCompactSubmenu320: Story = withViewportStory(
  mobileCompactSubmenuBase,
  'public320',
  'Mobile compact submenu / 320',
)

export const ManyItems: Story = {
  args: {
    navItems: manyNavItems,
  },
  parameters: {
    viewport: {
      defaultViewport: 'mobile1',
    },
  },
}

export const ManyItemsTablet: Story = {
  args: {
    navItems: manyNavItems,
  },
  parameters: {
    viewport: {
      defaultViewport: 'tablet',
    },
  },
}
