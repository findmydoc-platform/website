import React from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { CmsDocumentLanguage, DocumentLanguage } from '@/features/uiCopy/DocumentLanguage.client'

const route = vi.hoisted(() => ({ pathname: '/pflege/deutschland' }))

vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(),
}))

afterEach(() => {
  cleanup()
  document.documentElement.lang = ''
})

it('preserves the server-selected CMS language after hydration', () => {
  document.documentElement.lang = 'de'
  render(<DocumentLanguage initialLocale="de" />)

  expect(document.documentElement.lang).toBe('de')
})

it('matches the rendered CMS language in client navigation and restores the ordinary route default', () => {
  route.pathname = '/en/about'
  const { rerender } = render(<DocumentLanguage />)
  expect(document.documentElement.lang).toBe('en')

  route.pathname = '/pflege/deutschland'
  rerender(
    <DocumentLanguage>
      <CmsDocumentLanguage locale="de">Deutscher Inhalt</CmsDocumentLanguage>
    </DocumentLanguage>,
  )
  expect(document.documentElement.lang).toBe('de')

  route.pathname = '/posts/old-english-link'
  rerender(
    <DocumentLanguage>
      <CmsDocumentLanguage locale="en">English content</CmsDocumentLanguage>
    </DocumentLanguage>,
  )
  expect(document.documentElement.lang).toBe('en')

  route.pathname = '/login/patient'
  rerender(<DocumentLanguage />)
  expect(document.documentElement.lang).toBe('de')

  route.pathname = '/en/about'
  rerender(<DocumentLanguage />)
  expect(document.documentElement.lang).toBe('en')

  route.pathname = '/about'
  rerender(<DocumentLanguage />)
  expect(document.documentElement.lang).toBe('de')
})

it('updates the Holding document language during navigation and clears it when leaving Holding', () => {
  route.pathname = '/'
  const { rerender } = render(
    <DocumentLanguage initialLocale="de">
      <CmsDocumentLanguage locale="de">Deutscher Inhalt</CmsDocumentLanguage>
    </DocumentLanguage>,
  )
  expect(document.documentElement.lang).toBe('de')

  route.pathname = '/tr'
  rerender(
    <DocumentLanguage>
      <CmsDocumentLanguage locale="tr">Türkçe içerik</CmsDocumentLanguage>
    </DocumentLanguage>,
  )
  expect(document.documentElement.lang).toBe('tr')

  route.pathname = '/en'
  rerender(
    <DocumentLanguage>
      <CmsDocumentLanguage locale="en">English content</CmsDocumentLanguage>
    </DocumentLanguage>,
  )
  expect(document.documentElement.lang).toBe('en')

  route.pathname = '/'
  rerender(
    <DocumentLanguage>
      <CmsDocumentLanguage locale="de">Deutscher Inhalt</CmsDocumentLanguage>
    </DocumentLanguage>,
  )
  expect(document.documentElement.lang).toBe('de')

  route.pathname = '/en/posts'
  rerender(<DocumentLanguage />)
  expect(document.documentElement.lang).toBe('en')

  route.pathname = '/posts'
  rerender(<DocumentLanguage />)
  expect(document.documentElement.lang).toBe('de')
})
