import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Form } from '@/payload-types'
import { getForm } from '@/utilities/getForm'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const contactForm = {
  id: 1,
  title: 'Public Contact',
  slug: 'public-contact',
  fields: [{ blockType: 'email', name: 'email', required: true }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies Form

describe('getForm', () => {
  let originalEnv: NodeJS.ProcessEnv

  beforeEach(() => {
    originalEnv = { ...process.env }
    process.env.NEXT_PUBLIC_SERVER_URL = ''
    process.env.VERCEL_PROJECT_PRODUCTION_URL = ''
    mockFetch.mockReset()
  })

  afterEach(() => {
    process.env = originalEnv
    vi.clearAllMocks()
  })

  it('returns the complete Payload form for the requested slug', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://example.com'
    mockFetch.mockResolvedValue(Response.json({ docs: [contactForm] }))

    const result = await getForm(' public-contact ')

    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.com/api/forms?where%5Bslug%5D%5Bequals%5D=public-contact&limit=1&depth=0',
    )
    expect(result).toEqual(contactForm)
  })

  it('keeps server-prepared deployment access and application authentication on the same origin', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://configured.example.com'
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ docs: [] }),
    })

    await getForm('public-contact', {
      origin: 'https://generated-preview.vercel.app',
      headers: {
        authorization: 'Bearer verified-token',
        cookie: 'sb-project-auth-token=verified-session',
        'x-vercel-trusted-oidc-idp-token': 'website-current-invocation',
      },
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'https://generated-preview.vercel.app/api/forms?where%5Bslug%5D%5Bequals%5D=public-contact&limit=1&depth=0',
      {
        cache: 'no-store',
        redirect: 'error',
        headers: {
          Authorization: 'Bearer verified-token',
          Cookie: 'sb-project-auth-token=verified-session',
          'x-vercel-trusted-oidc-idp-token': 'website-current-invocation',
        },
      },
    )
  })

  it('uses localhost fallback when NEXT_PUBLIC_SERVER_URL is empty', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = ''

    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ docs: [{ id: 1, title: 'Public Contact', slug: 'public-contact' }] }),
    })

    await getForm('public-contact')

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/forms?where%5Bslug%5D%5Bequals%5D=public-contact&limit=1&depth=0',
    )
  })

  it('uses Vercel production URL fallback when NEXT_PUBLIC_SERVER_URL is empty', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = ''
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'portal.vercel.app'

    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ docs: [{ id: 1, title: 'Public Contact', slug: 'public-contact' }] }),
    })

    await getForm('public-contact')

    expect(mockFetch).toHaveBeenCalledWith(
      'https://portal.vercel.app/api/forms?where%5Bslug%5D%5Bequals%5D=public-contact&limit=1&depth=0',
    )
  })

  it('handles base URL with trailing slash without producing double slashes', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://example.com/'

    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ docs: [{ id: 1, title: 'Public Contact', slug: 'public-contact' }] }),
    })

    await getForm('public-contact')

    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.com/api/forms?where%5Bslug%5D%5Bequals%5D=public-contact&limit=1&depth=0',
    )
  })

  it('encodes special characters in slug', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = ''

    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ docs: [{ id: 1, title: 'Public Contact', slug: 'public contact' }] }),
    })

    await getForm('public contact')

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/forms?where%5Bslug%5D%5Bequals%5D=public+contact&limit=1&depth=0',
    )
  })

  it('returns null when no form exists for slug', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ docs: [] }),
    })

    await expect(getForm('missing-form')).resolves.toBeNull()
  })

  it.each([
    ['a null body', null],
    ['a missing document list', {}],
    ['a non-array document list', { docs: contactForm }],
    ['a missing form ID', { docs: [{ title: 'Contact', slug: 'public-contact' }] }],
    ['a non-numeric form ID', { docs: [{ ...contactForm, id: {} }] }],
    ['a fractional form ID', { docs: [{ ...contactForm, id: 1.5 }] }],
    ['a missing title', { docs: [{ id: 1, slug: 'public-contact' }] }],
    ['a different slug', { docs: [{ ...contactForm, slug: 'other-contact' }] }],
  ])('returns null for a successful response with %s', async (_, body) => {
    mockFetch.mockResolvedValue(Response.json(body))

    await expect(getForm('public-contact')).resolves.toBeNull()
  })

  it('returns null for empty slug', async () => {
    await expect(getForm('   ')).resolves.toBeNull()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('throws on non-ok responses', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
    })

    await expect(getForm('public-contact')).rejects.toThrow('Could not load form')
  })

  it('throws network errors', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'))

    await expect(getForm('public-contact')).rejects.toThrow('Network error')
  })
})
