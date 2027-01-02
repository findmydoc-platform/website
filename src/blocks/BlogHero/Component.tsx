import React from 'react'

import type { BlogHeroBlock as BlogHeroBlockProps } from '@/payload-types'

import { BlogHero } from '@/components/organisms/Blog/BlogHero'

export const BlogHeroBlock: React.FC<BlogHeroBlockProps> = ({ title, subtitle }) => {
  return <BlogHero title={title ?? undefined} subtitle={subtitle ?? undefined} />
}
