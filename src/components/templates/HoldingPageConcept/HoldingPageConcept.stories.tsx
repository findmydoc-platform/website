import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import { LanguageSwitcher } from '@/components/molecules/LanguageSwitcher'
import { ContactRequestForm } from '@/components/organisms/Contact/ContactRequestForm.client'
import { HoldingPageConcept } from '@/components/templates/HoldingPageConcept'
import { TemporaryLandingBlogSection } from '@/components/templates/TemporaryLandingPage/TemporaryLandingBlogSection'
import { holdingPageConcept } from '@/stories/fixtures/holdingPageConcepts'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const submitContact = () => new Promise<void>((resolve) => setTimeout(resolve, 120))

const contactForm = (
  <ContactRequestForm
    contactMode="full"
    contactFormSlug="public-contact"
    onSubmitContact={submitContact}
    primaryCtaLabel="Send message"
  />
)

const holdingBlogSection = (
  <TemporaryLandingBlogSection
    ctaHref="/posts"
    ctaLabel="View all articles"
    description="Practical guidance and clear context for comparing clinics, treatments, and quality signals."
    posts={[
      {
        title: 'How to compare clinic quality signals',
        excerpt: 'A practical guide to structured comparisons before contacting a clinic.',
        href: '/posts/quality-signals',
        category: 'Clinic comparison',
      },
      {
        title: 'Questions to ask before treatment abroad',
        excerpt: 'Prepare the first conversation and make expectations easier to compare.',
        href: '/posts/questions-before-treatment',
        category: 'Patient guidance',
      },
      {
        title: 'Understanding treatment estimates',
        excerpt: 'Put estimates, services, and follow-up details into context.',
        href: '/posts/treatment-estimates',
        category: 'Treatments',
      },
    ]}
    postsLanguage="en"
    title="Latest insights"
  />
)

const meta = {
  title: 'Internal/Landing/Templates/HoldingPageConcept',
  component: HoldingPageConcept,
  render: (args) => (
    <HoldingPageConcept
      {...args}
      contactForm={
        <ContactRequestForm
          contactMode={args.contactMode ?? 'full'}
          contactFormSlug="public-contact"
          onSubmitContact={submitContact}
          primaryCtaLabel={args.primaryCtaLabel}
        />
      }
    />
  ),
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: [
          'This story documents the findmydoc production holding landing page concept.',
          '',
          'Purpose:',
          '- Provide a premium, brand-consistent placeholder homepage while the platform is not fully public yet.',
          '- Reduce go-live risk by validating messaging, trust cues, legal links, and contact capture before switching the real homepage on.',
          '',
          'How it is intended to be used in production:',
          '- A feature flag/environment toggle enables the holding page for production traffic until launch.',
          '- When the toggle is turned off, the full site becomes the default experience.',
          '',
          'What the holding page must communicate:',
          '- Comparison-first positioning: visitors should immediately understand that findmydoc helps compare clinics abroad.',
          '- Neutral information cues: emphasize clinic-provided profiles, listed services, and contact options without quality claims.',
          '- A clear next step: capture contact intent with a simple message form.',
          '- Legal clarity: always keep Privacy Policy and Imprint visible.',
          '',
          'Hero video template notes:',
          '- The hero is intentionally dominant (near fullscreen) to create a calm, premium first impression.',
          '- If a `heroVideo.videoSrc` is missing, the UI shows a visible placeholder to prevent silent regressions.',
          '- The final video asset can be swapped without changing layout or copy.',
          '',
          'Context:',
          '- This direction was designed as a light (white) page system, not a dark landing page.',
          '- Copy is written to be production-ready and aligned with the existing SEO style for findmydoc (comparison, trust, cross-border care).',
        ].join('\n'),
      },
    },
  },
  tags: ['autodocs', 'domain:landing', 'layer:template', 'status:experimental', 'used-in:shared'],
  args: {
    ...holdingPageConcept,
    afterSignals: holdingBlogSection,
    contactForm,
  },
} satisfies Meta<typeof HoldingPageConcept>

export default meta

type Story = StoryObj<typeof meta>

const mobileStressArgs = {
  ...holdingPageConcept,
  afterSignals: holdingBlogSection,
  contactForm,
  contactDescription:
    'Use this contact form to send us a direct request. Include a short title, your message, and your email so we can reply with launch timing and first-access details.',
  footerLinks: holdingPageConcept.footerLinks.map((link, index) =>
    index === 0 ? { ...link, label: 'Contact and launch updates' } : link,
  ),
  primaryCtaLabel: 'Request early access',
} satisfies Story['args']

const assertConceptFrame: Story['play'] = async ({ args, canvasElement }) => {
  const canvas = within(canvasElement)

  await expect(canvas.getByRole('heading', { name: String(args.title) })).toBeInTheDocument()
  await expect(canvas.getAllByRole('button', { name: String(args.primaryCtaLabel) }).length).toBeGreaterThanOrEqual(1)
  await expect(canvas.getByRole('link', { name: 'Privacy Policy' })).toBeInTheDocument()
  await expect(canvas.getByRole('link', { name: 'Imprint' })).toBeInTheDocument()
  await expect(canvas.getByLabelText('Email')).toBeInTheDocument()
  await expect(canvas.getByRole('heading', { level: 2, name: 'Latest insights' })).toBeInTheDocument()

  if (args.contactMode === 'compact') {
    await expect(canvas.queryByLabelText('Name')).not.toBeInTheDocument()
    await expect(canvas.queryByLabelText('Message')).not.toBeInTheDocument()
  } else {
    await expect(canvas.getByLabelText('Name')).toBeInTheDocument()
    await expect(canvas.getByLabelText('Message')).toBeInTheDocument()
  }

  await expect(canvas.getByTestId('immersive-video-hero')).toBeInTheDocument()

  const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
  const useReducedMotionFallback = args.heroVideo?.useReducedMotionFallback ?? true
  const withCrossfade = args.heroVideo?.withCrossfade ?? true
  const expectedPlaybackRate = (args.heroVideo?.playbackRate ?? 1).toFixed(2)

  if (!args.heroVideo?.videoSrc) {
    await expect(canvas.getByTestId('hero-video-placeholder')).toBeInTheDocument()
    return
  }

  if (prefersReducedMotion && useReducedMotionFallback) {
    await expect(canvas.getByTestId('hero-video-reduced-motion-fallback')).toBeInTheDocument()
    await expect(canvas.queryByTestId('hero-video-layer-a')).not.toBeInTheDocument()
    await expect(canvas.queryByTestId('hero-video-layer-b')).not.toBeInTheDocument()
    await expect(canvas.queryByTestId('hero-video-native')).not.toBeInTheDocument()
    return
  }

  if (withCrossfade) {
    const layerA = canvas.getByTestId('hero-video-layer-a')
    const layerB = canvas.getByTestId('hero-video-layer-b')

    await expect(layerA).toBeInTheDocument()
    await expect(layerB).toBeInTheDocument()
    await expect(layerA.getAttribute('data-video-source')).toBe(layerB.getAttribute('data-video-source'))
    await expect(layerA.getAttribute('data-video-source')).toBe(args.heroVideo.videoSrc)
    await expect(layerA.getAttribute('data-video-playback-rate')).toBe(expectedPlaybackRate)
    await expect(layerB.getAttribute('data-video-playback-rate')).toBe(expectedPlaybackRate)
    await expect(canvas.queryByTestId('hero-video-native')).not.toBeInTheDocument()
  } else {
    const nativeVideo = canvas.getByTestId('hero-video-native')
    await expect(nativeVideo).toBeInTheDocument()
    await expect(nativeVideo.getAttribute('data-video-source')).toBe(args.heroVideo.videoSrc)
    await expect(nativeVideo.getAttribute('data-video-playback-rate')).toBe(expectedPlaybackRate)
    await expect(canvas.queryByTestId('hero-video-layer-a')).not.toBeInTheDocument()
    await expect(canvas.queryByTestId('hero-video-layer-b')).not.toBeInTheDocument()
  }
}

export const HoldingPage: Story = {
  args: {
    ...holdingPageConcept,
    afterSignals: holdingBlogSection,
    contactForm,
  },
  play: assertConceptFrame,
}

export const LongHeadline: Story = {
  args: {
    title: 'Ihre Beratungs\u00adplattform für Gesundheits\u00adfragen.',
    statusLabel: 'Veröffentlichung in Vorbereitung',
    eyebrow: 'Orientierung vor dem ersten Gespräch',
    description: 'Vergleichen Sie die Angebote und bereiten Sie Ihre Fragen für den ersten Termin in der Klinik vor.',
    primaryCtaLabel: 'Anfrage stellen',
    heroOverlay: (
      <LanguageSwitcher
        currentValue="de"
        options={[
          { href: '#en', label: 'EN', value: 'en' },
          { href: '#de', label: 'DE', value: 'de' },
          { href: '#tr', label: 'TR', value: 'tr' },
        ]}
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const heading = canvas.getByRole('heading', { level: 1 })
    await document.fonts.ready
    const style = getComputedStyle(heading)
    const lines = Math.round(heading.scrollHeight / Number.parseFloat(style.lineHeight))
    if (window.innerWidth >= 640) await expect(lines).toBe(2)
    else await expect(lines).toBeLessThanOrEqual(3)
    await expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth)
    if (heading.scrollHeight > heading.clientHeight) await expect(style.overflowY).toBe('visible')

    const languages = canvas.getByRole('navigation')
    const status = canvas.getByText('Veröffentlichung in Vorbereitung')
    const badge = status.getBoundingClientRect()
    const navigation = languages.getBoundingClientRect()
    await expect(status.scrollWidth).toBeLessThanOrEqual(status.clientWidth)
    await expect(badge.right <= navigation.left || badge.bottom <= navigation.top).toBe(true)
    await expect(navigation.bottom).toBeLessThanOrEqual(heading.getBoundingClientRect().top)
    for (const link of within(languages).getAllByRole('link')) {
      const { width, height } = link.getBoundingClientRect()
      await expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    }
  },
}

export const LongHeadline320: Story = withViewportStory(LongHeadline, 'public320', 'Long headline / 320')
export const LongHeadline375: Story = withViewportStory(LongHeadline, 'public375', 'Long headline / 375')
export const LongHeadline1024: Story = withViewportStory(LongHeadline, 'public1024', 'Long headline / 1024')

export const MobileStress: Story = {
  args: mobileStressArgs,
  play: assertConceptFrame,
}

const mobileStressSubmit = (useShortInput: boolean): Story => ({
  args: mobileStressArgs,
  play: async ({ args, canvasElement }) => {
    await assertConceptFrame({ args, canvasElement } as Parameters<NonNullable<Story['play']>>[0])

    const canvas = within(canvasElement)
    const heroCta = canvas.getByRole('link', { name: String(args.primaryCtaLabel) })

    await expect(heroCta).toHaveAttribute('href', '#contact')
    await expect(document.getElementById('contact')).not.toBeNull()

    if (window.innerWidth >= 640) {
      const scrollDownLink = canvas.getByRole('link', { name: 'Scroll down' })
      await expect(scrollDownLink).toHaveAttribute('href', '#landing-content-start')
      await expect(document.getElementById('landing-content-start')).not.toBeNull()
    }

    await userEvent.click(canvas.getByRole('button', { name: String(args.primaryCtaLabel) }))

    await waitFor(() => {
      expect(canvas.getByText('Name is required.')).toBeInTheDocument()
    })

    await userEvent.type(canvas.getByLabelText('Name'), useShortInput ? 'Taylor' : 'Taylor Brooks')
    await userEvent.type(canvas.getByLabelText('Email'), useShortInput ? 't@example.com' : 'taylor@findmydoc.com')
    await userEvent.type(
      canvas.getByLabelText('Message'),
      useShortInput ? 'Send updates.' : 'Please keep me updated about the launch timeline and early access options.',
    )

    await userEvent.click(canvas.getByRole('button', { name: String(args.primaryCtaLabel) }))

    await waitFor(() => {
      expect(canvas.getByRole('status')).toBeInTheDocument()
    })
  },
})

const mobileStressSubmitBase = mobileStressSubmit(false)
const mobileStressShortInput = mobileStressSubmit(true)

export const MobileStress320: Story = withViewportStory(mobileStressSubmitBase, 'public320', 'Mobile stress / 320')
export const MobileStress375: Story = withViewportStory(mobileStressShortInput, 'public375', 'Mobile stress / 375')
export const MobileStress640: Story = withViewportStory(mobileStressSubmitBase, 'public640', 'Mobile stress / 640')
export const MobileStress768: Story = withViewportStory(mobileStressShortInput, 'public768', 'Mobile stress / 768')
export const MobileStress1024: Story = withViewportStory(mobileStressShortInput, 'public1024', 'Mobile stress / 1024')
export const MobileStress1280: Story = withViewportStory(mobileStressSubmitBase, 'public1280', 'Mobile stress / 1280')
export const MobileStress320Short: Story = withViewportStory(
  mobileStressSubmitBase,
  'public320Short',
  'Mobile stress / 320 short',
)
export const MobileStress375Short: Story = withViewportStory(
  mobileStressSubmitBase,
  'public375Short',
  'Mobile stress / 375 short',
)
