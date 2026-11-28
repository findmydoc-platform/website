import { JSDOM } from 'jsdom'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { BlogCardCollection } from '@/components/organisms/Blog/BlogCardCollection'

describe('BlogCardCollection', () => {
  it('renders a decorative placeholder when no article image is provided', () => {
    const posts = [
      {
        title: 'No media',
        href: '/posts/no-media',
        excerpt: 'Testing layout without images.',
        dateLabel: '1 Jan 2024',
        readTime: '2 Min. Lesezeit',
      },
    ]

    const markup = renderToStaticMarkup(React.createElement(BlogCardCollection, { posts }))

    const document = new JSDOM(markup).window.document
    const placeholder = document.querySelector('img[src*="/images/blog-placeholder-1600-900.svg"]')

    expect(placeholder?.getAttribute('alt')).toBe('')
  })
})
