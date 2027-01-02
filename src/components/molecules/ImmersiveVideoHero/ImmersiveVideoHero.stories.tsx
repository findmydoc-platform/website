import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, waitFor, within } from 'storybook/test'

import { ImmersiveVideoHero } from '@/components/molecules/ImmersiveVideoHero'
import { storyHoldingHeroMedia } from '@/stories/fixtures/assets'
import { assertHeroMedia } from '@/stories/utils/assertHeroMedia'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const meta = {
  title: 'Shared/Molecules/ImmersiveVideoHero',
  component: ImmersiveVideoHero,
  parameters: {
    demoFrame: false,
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'A single muted video loops over a matching first frame. The still remains visible when playback is unavailable.',
      },
    },
  },
  tags: ['autodocs', 'domain:shared', 'layer:molecule', 'status:stable', 'used-in:shared'],
  args: {
    ...storyHoldingHeroMedia,
    ctaHref: '#contact',
    ctaLabel: 'Join launch updates',
    descriptionText:
      'findmydoc is launching a clearer way to compare clinics abroad. This hero keeps motion premium while preserving readability.',
    eyebrowText: 'Clinic comparison starts with structured information',
    headlineText: 'A new way to compare clinics abroad starts here.',
    mediaAlt: 'Medical consultation background video',
    requiredLabel: 'Background video currently unavailable',
    subheadlineText: 'Compare clinic-provided profiles before contact.',
    useReducedMotionFallback: true,
  },
} satisfies Meta<typeof ImmersiveVideoHero>

export default meta

type Story = StoryObj<typeof meta>

const assertBaseHero: Story['play'] = async ({ args, canvasElement }) => {
  const canvas = within(canvasElement)

  if (args.headlineText) {
    await expect(canvas.getByRole('heading', { name: String(args.headlineText) })).toBeInTheDocument()
  }

  if (args.ctaLabel && args.ctaHref) {
    await expect(canvas.getByRole('link', { name: String(args.ctaLabel) })).toHaveAttribute(
      'href',
      String(args.ctaHref),
    )
  } else if (args.ctaLabel) {
    await expect(canvas.queryByRole('button', { name: String(args.ctaLabel) })).not.toBeInTheDocument()
    await expect(canvas.queryByRole('link', { name: String(args.ctaLabel) })).not.toBeInTheDocument()
  }
}

const assertVideoHero: Story['play'] = async (context) => {
  await assertBaseHero(context)
  const { args, canvasElement } = context
  const hero = within(canvasElement).getByTestId('immersive-video-hero')
  await assertHeroMedia(hero, args.mediaAlt ?? meta.args.mediaAlt, args.playbackRate)
  if (args.useReducedMotionFallback && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await expect(hero.querySelector('video')).toBeNull()
  }
}

export const WithCrossfade: Story = {
  play: assertVideoHero,
}

export const WithoutCrossfade: Story = {
  args: {
    crossfadeMs: 0,
    useReducedMotionFallback: false,
  },
  play: assertVideoHero,
}

export const WithoutButton: Story = {
  args: {
    ctaHref: undefined,
    ctaLabel: 'Join launch updates',
  },
  play: async (context) => {
    await assertBaseHero(context)
  },
}

export const MissingVideo: Story = {
  args: {
    videoSources: [],
  },
  play: async (context) => {
    await assertBaseHero(context)
    const canvas = within(context.canvasElement)
    await expect(canvas.getByTestId('hero-video-placeholder')).toBeInTheDocument()
  },
}

export const PlaybackUnavailable: Story = {
  args: { useReducedMotionFallback: false },
  play: async (context) => {
    await assertVideoHero(context)
    const clip = context.canvasElement.querySelector('video')
    if (!clip) return

    const sources = clip.querySelectorAll('source')
    await fireEvent.error(sources[0]!)
    await expect(clip).toBeInTheDocument()
    await fireEvent.error(sources[1]!)
    await waitFor(() => expect(context.canvasElement.querySelector('video')).toBeNull())
    await assertVideoHero(context)
  },
}

export const WithCrossfade320: Story = withViewportStory(WithCrossfade, 'public320', 'With crossfade / 320')
export const WithCrossfade375: Story = withViewportStory(WithCrossfade, 'public375', 'With crossfade / 375')
export const WithCrossfade640: Story = withViewportStory(WithCrossfade, 'public640', 'With crossfade / 640')
export const WithCrossfade768: Story = withViewportStory(WithCrossfade, 'public768', 'With crossfade / 768')
export const WithCrossfade1024: Story = withViewportStory(WithCrossfade, 'public1024', 'With crossfade / 1024')
export const WithCrossfade1280: Story = withViewportStory(WithCrossfade, 'public1280', 'With crossfade / 1280')
export const WithCrossfade320Short: Story = withViewportStory(
  WithCrossfade,
  'public320Short',
  'With crossfade / 320 short',
)
export const WithCrossfade375Short: Story = withViewportStory(
  WithCrossfade,
  'public375Short',
  'With crossfade / 375 short',
)

export const MissingVideo320: Story = withViewportStory(MissingVideo, 'public320', 'Missing video / 320')
export const MissingVideo375: Story = withViewportStory(MissingVideo, 'public375', 'Missing video / 375')
export const MissingVideo640: Story = withViewportStory(MissingVideo, 'public640', 'Missing video / 640')
export const MissingVideo768: Story = withViewportStory(MissingVideo, 'public768', 'Missing video / 768')
export const MissingVideo1024: Story = withViewportStory(MissingVideo, 'public1024', 'Missing video / 1024')
export const MissingVideo1280: Story = withViewportStory(MissingVideo, 'public1280', 'Missing video / 1280')
