import React from 'react'
import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { UiLink } from '@/components/molecules/Link'
import NavigationLink, { type NavigationLinkProps } from '@/components/molecules/Link/NavigationLink'

vi.mock('@/components/molecules/Link/prefetchApprovals', () => ({
  prefetchApprovals: { selectedArticle: '/posts/selected', external: '//example.com/posts/selected' },
}))

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch }: { children: React.ReactNode; href: string; prefetch?: boolean | string }) => (
    <a href={href} data-prefetch={String(prefetch ?? 'auto')}>
      {children}
    </a>
  ),
}))

describe('navigation links', () => {
  it.each(['inline', 'default'] as const)(
    'leaves %s links navigable with prefetch disabled by default',
    (appearance) => {
      render(<UiLink href="/posts/example" label="Example article" appearance={appearance} />)

      const link = screen.getByRole('link', { name: 'Example article' })
      expect(link).toHaveAttribute('href', '/posts/example')
      expect(link).toHaveAttribute('data-prefetch', 'false')
    },
  )

  it.each([
    ['/posts/selected', 'selectedArticle', 'auto'],
    ['/posts/other', 'selectedArticle', 'false'],
    ['/posts/selected', 'unknown', 'false'],
    ['//example.com/posts/selected', 'external', 'false'],
  ])('prefetches %s only with its matching approval', (href, approval, expected) => {
    const prefetchApproval = approval as NonNullable<NavigationLinkProps['prefetchApproval']>
    render(
      <NavigationLink href={href} prefetchApproval={prefetchApproval}>
        Example article
      </NavigationLink>,
    )

    expect(screen.getByRole('link', { name: 'Example article' })).toHaveAttribute('data-prefetch', expected)
  })

  it.each([
    ['/posts/selected', 'auto'],
    ['/posts/other', 'false'],
  ])('prefetches a link displayed as %s only when it matches the approved URL', (as, expected) => {
    const prefetchApproval = 'selectedArticle' as NonNullable<NavigationLinkProps['prefetchApproval']>
    render(
      <NavigationLink href="/posts/selected" as={as} prefetchApproval={prefetchApproval}>
        Example article
      </NavigationLink>,
    )

    expect(screen.getByRole('link', { name: 'Example article' })).toHaveAttribute('data-prefetch', expected)
  })
})
