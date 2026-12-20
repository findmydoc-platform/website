import type { Meta, StoryObj } from '@storybook/react-vite'
import { Media } from '@/components/molecules/Media'

const meta = {
  title: 'Shared/Molecules/Media',
  component: Media,
  tags: ['autodocs', 'domain:shared', 'layer:molecule', 'status:stable', 'used-in:shared'],
} satisfies Meta<typeof Media>

export default meta
type Story = StoryObj<typeof meta>

export const ImageResource: Story = {
  args: {
    src: '/fmd-logo-1-dark.svg',
    alt: 'findmydoc logo',
    width: 933,
    height: 181,
    className: 'flex justify-center',
    imgClassName: 'h-20 w-auto',
  },
}

export const VideoResource: Story = {
  args: {
    src: '/stories/flower.mp4',
    alt: 'Sample looping video',
    type: 'video',
    className: 'flex justify-center',
    videoClassName: 'w-full rounded-xl border border-border',
  },
}
