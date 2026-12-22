import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'

import RichText from '@/blocks/_shared/RichText'
import { Heading } from '@/components/atoms/Heading'
import { Content } from '@/components/organisms/Content'
import type { ContentColumn } from '@/components/organisms/Content'
import { Container } from '@/components/molecules/Container'
import { getStoryImageSrc, storyClinicImages } from '@/stories/fixtures/assets'
import { sampleRichText } from '@/stories/fixtures/cms'
import { withMockRouter } from '@/stories/utils/routerDecorator'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const pageColumns: ContentColumn[] = [
  {
    size: 'half',
    richText: (
      <div className="space-y-3">
        <p className="text-lg font-semibold">Comparing treatment pathways</p>
        <p className="text-muted-foreground">
          Use concise sections, supporting imagery, and trustworthy details to keep long-form CMS pages readable on
          mobile.
        </p>
      </div>
    ),
    image: {
      src: getStoryImageSrc(storyClinicImages.listing.interior),
      width: 1600,
      height: 1063,
      alt: 'Bright clinic interior corridor',
    },
    imagePosition: 'right',
    caption: 'Example supporting media for a CMS-driven explainer page',
    link: {
      href: '/posts',
      label: 'Read related articles',
    },
  },
  {
    size: 'half',
    richText: (
      <div className="space-y-3">
        <p className="text-lg font-semibold">What patients need next</p>
        <p className="text-muted-foreground">
          Stack dense text, subheadings, and links so the CTA hierarchy stays clear from 320px upward.
        </p>
      </div>
    ),
  },
]

const legalDenseColumns: ContentColumn[] = [
  {
    size: 'full',
    richText: (
      <div className="space-y-4 text-muted-foreground">
        <p className="text-base font-semibold text-foreground">Data processing overview</p>
        <p>
          We process personal data only where a lawful basis exists, including the provision of the website, response
          handling, abuse prevention, analytics when consent is granted, and legal retention duties.
        </p>
        <p>
          Depending on the request, this may include connection metadata, browser details, submitted contact
          information, consent preferences, and service logs required to keep the platform secure and understandable for
          users across jurisdictions.
        </p>
        <p>
          Where processors are involved, they are bound by written agreements and may only use the data to provide the
          contracted service. International transfers require suitable safeguards and are documented in the applicable
          privacy information.
        </p>
      </div>
    ),
  },
]

const meta = {
  title: 'Domain/Cms/Templates/CmsPage',
  decorators: [withMockRouter],
  parameters: {
    layout: 'fullscreen',
  },
  tags: ['autodocs', 'domain:cms', 'layer:template', 'status:stable', 'used-in:route:/(pages)/[...slug]'],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const MixedBlocks: Story = {
  render: () => (
    <article className="pt-12 pb-20 sm:pt-16 sm:pb-24">
      <Container className="mb-8 sm:mb-12">
        <div className="mx-auto max-w-3xl">
          <Heading as="h1" size="h1" align="left" className="text-3xl sm:text-4xl">
            Planning a treatment abroad without losing context
          </Heading>
        </div>
      </Container>

      <RichText data={sampleRichText} />
      <Content columns={pageColumns} />
      <RichText data={sampleRichText} />
    </article>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Planning a treatment abroad without losing context' }),
    ).toBeInTheDocument()
    await expect(canvas.getByRole('img', { name: 'Bright clinic interior corridor' })).toBeInTheDocument()
    await expect(canvas.getByRole('link', { name: 'Read related articles' })).toBeInTheDocument()
  },
}

const playMixedBlocksLayout: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement)
  const article = canvas.getByRole('article')
  const bounds = article.getBoundingClientRect()
  const elements = [canvas.getByRole('heading', { level: 1 }), canvas.getByRole('img'), canvas.getByRole('link')]

  for (const element of elements) {
    await expect(element).toBeVisible()
    const { left, right, width } = element.getBoundingClientRect()
    expect(width).toBeGreaterThan(0)
    expect(left).toBeGreaterThanOrEqual(bounds.left)
    expect(right).toBeLessThanOrEqual(bounds.right)
  }
}

function responsiveStory(story: Story, label: string, play: Story['play']) {
  return (width: 320 | 375 | 640 | 768 | 1024 | 1280): Story =>
    withViewportStory(
      {
        ...story,
        play,
        decorators: [
          (Story) => (
            <div style={{ width, maxWidth: '100%' }}>
              <Story />
            </div>
          ),
        ],
      },
      `public${width}`,
      `${label} / ${width}`,
    )
}

const mixedBlocksAt = responsiveStory(MixedBlocks, 'Mixed blocks', playMixedBlocksLayout)

export const MixedBlocks320: Story = mixedBlocksAt(320)
export const MixedBlocks375: Story = mixedBlocksAt(375)
export const MixedBlocks640: Story = mixedBlocksAt(640)
export const MixedBlocks768: Story = mixedBlocksAt(768)
export const MixedBlocks1024: Story = mixedBlocksAt(1024)
export const MixedBlocks1280: Story = mixedBlocksAt(1280)

export const LegalDense: Story = {
  render: () => (
    <article className="pt-12 pb-20 sm:pt-16 sm:pb-24">
      <Container className="mb-8 sm:mb-12">
        <div className="mx-auto max-w-3xl">
          <Heading as="h1" size="h1" align="left" className="text-3xl sm:text-4xl">
            Privacy information and legal responsibilities
          </Heading>
        </div>
      </Container>

      <Content columns={legalDenseColumns} />
      <Content columns={legalDenseColumns} />
    </article>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Privacy information and legal responsibilities' }),
    ).toBeInTheDocument()
    await expect(canvas.getAllByText('Data processing overview').length).toBeGreaterThanOrEqual(1)
  },
}

const playLegalDenseLayout: Story['play'] = async ({ canvasElement }) => {
  const article = within(canvasElement).getByRole('article')
  const articleBounds = article.getBoundingClientRect()
  expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth)

  const paragraphs = within(article).getAllByRole('paragraph')
  for (const paragraph of paragraphs) {
    await expect(paragraph).toBeVisible()
    const text = document.createRange()
    text.selectNodeContents(paragraph)
    const bounds = text.getBoundingClientRect()
    expect(bounds.width).toBeGreaterThan(0)
    expect(bounds.left).toBeGreaterThanOrEqual(articleBounds.left)
    expect(bounds.right).toBeLessThanOrEqual(articleBounds.right)
  }
}

const legalDenseAt = responsiveStory(LegalDense, 'Legal dense', playLegalDenseLayout)

export const LegalDense320: Story = legalDenseAt(320)
export const LegalDense375: Story = legalDenseAt(375)
export const LegalDense640: Story = legalDenseAt(640)
export const LegalDense768: Story = legalDenseAt(768)
export const LegalDense1024: Story = legalDenseAt(1024)
export const LegalDense1280: Story = legalDenseAt(1280)
