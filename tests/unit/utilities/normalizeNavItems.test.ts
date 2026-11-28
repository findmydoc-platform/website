/**
 * Unit tests for normalizeNavItems utility
 */

import { describe, it, expect } from 'vitest'
import { normalizeFooterNavGroups, normalizeHeaderNavItems, normalizeNavItems } from '@/utilities/normalizeNavItems'
import type { UiLinkProps } from '@/components/molecules/Link'

describe('normalizeNavItems', () => {
  it('should return empty array when data is null', () => {
    const result = normalizeNavItems(null)
    expect(result).toEqual([])
  })

  it('should return empty array when data is undefined', () => {
    const result = normalizeNavItems(undefined)
    expect(result).toEqual([])
  })

  it('should return empty array when navItems is null', () => {
    const result = normalizeNavItems({ navItems: null })
    expect(result).toEqual([])
  })

  it('should return empty array when navItems is undefined', () => {
    const result = normalizeNavItems({ navItems: undefined })
    expect(result).toEqual([])
  })

  it('should return empty array when navItems is empty', () => {
    const result = normalizeNavItems({ navItems: [] })
    expect(result).toEqual([])
  })

  it('should normalize a custom link', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/about',
            label: 'About Us',
            newTab: false,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toEqual([
      {
        href: '/about',
        label: 'About Us',
        newTab: false,
        appearance: 'inline',
      } satisfies UiLinkProps,
    ])
  })

  it('should normalize a reference link to pages', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'reference',
            reference: {
              relationTo: 'pages',
              value: {
                slug: 'home',
              },
            },
            label: 'Home',
            newTab: false,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toEqual([
      {
        href: '/home',
        label: 'Home',
        newTab: false,
        appearance: 'inline',
      },
    ])
  })

  it('should normalize a reference link to posts', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'reference',
            reference: {
              relationTo: 'posts',
              value: {
                slug: 'my-post',
              },
            },
            label: 'Latest Post',
            newTab: false,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toEqual([
      {
        href: '/posts/my-post',
        label: 'Latest Post',
        newTab: false,
        appearance: 'inline',
      },
    ])
  })

  it('should handle newTab true', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: 'https://external.com',
            label: 'External Link',
            newTab: true,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result[0]?.newTab).toBe(true)
  })

  it('should default newTab to false when missing', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/about',
            label: 'About',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result[0]?.newTab).toBe(false)
  })

  it('should handle null label', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/about',
            label: null,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result[0]?.label).toBe(null)
  })

  it('should filter out items with no valid href', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/valid',
            label: 'Valid',
          },
        },
        {
          link: {
            type: 'custom',
            url: '',
            label: 'Invalid - Empty URL',
          },
        },
        {
          link: {
            type: 'custom',
            url: null,
            label: 'Invalid - Null URL',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toHaveLength(1)
    expect(result[0]?.href).toBe('/valid')
  })

  it('should filter out items with non-object link', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/valid',
            label: 'Valid',
          },
        },
        {
          link: 'string-link',
        },
        {
          link: null,
        },
        {
          link: undefined,
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toHaveLength(1)
    expect(result[0]?.href).toBe('/valid')
  })

  it('should handle multiple valid nav items', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/home',
            label: 'Home',
            newTab: false,
          },
        },
        {
          link: {
            type: 'custom',
            url: '/about',
            label: 'About',
            newTab: false,
          },
        },
        {
          link: {
            type: 'custom',
            url: '/contact',
            label: 'Contact',
            newTab: true,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toHaveLength(3)
    expect(result[0]?.href).toBe('/home')
    expect(result[1]?.href).toBe('/about')
    expect(result[2]?.href).toBe('/contact')
    expect(result[2]?.newTab).toBe(true)
  })

  it('should handle mixed valid and invalid items', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/valid1',
            label: 'Valid 1',
          },
        },
        {
          link: null,
        },
        {
          link: {
            type: 'custom',
            url: '/valid2',
            label: 'Valid 2',
          },
        },
        {
          link: {
            type: 'custom',
            url: '',
            label: 'Invalid',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toHaveLength(2)
    expect(result[0]?.href).toBe('/valid1')
    expect(result[1]?.href).toBe('/valid2')
  })

  it('should set appearance to inline for all items', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/link1',
            label: 'Link 1',
          },
        },
        {
          link: {
            type: 'custom',
            url: '/link2',
            label: 'Link 2',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result.every((item) => item.appearance === 'inline')).toBe(true)
  })

  it('should handle reference with invalid structure', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'reference',
            reference: {
              // Missing relationTo or value
            },
            label: 'Invalid Reference',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toEqual([])
  })

  it('should handle reference with missing slug', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'reference',
            reference: {
              relationTo: 'posts',
              value: {
                // Missing slug
              },
            },
            label: 'Invalid Reference',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result).toEqual([])
  })

  it('should handle invalid type value', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'invalid-type' as unknown as 'custom' | 'reference',
            url: '/test',
            label: 'Test',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    // Should still work because it falls back to url
    expect(result).toHaveLength(1)
    expect(result[0]?.href).toBe('/test')
  })

  it('should handle non-string label gracefully', () => {
    const data = {
      navItems: [
        {
          link: {
            type: 'custom',
            url: '/test',
            label: 123 as unknown as string,
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    expect(result[0]?.label).toBe(null)
  })

  it('should handle empty string type and fallback to url', () => {
    const data = {
      navItems: [
        {
          link: {
            type: '' as unknown as 'custom' | 'reference',
            url: '/fallback-url',
            label: 'Test Label',
          },
        },
      ],
    }

    const result = normalizeNavItems(data)

    // Empty string type should still resolve to the URL
    expect(result).toHaveLength(1)
    expect(result[0]?.href).toBe('/fallback-url')
    expect(result[0]?.label).toBe('Test Label')
  })
})

/**
 * Unit tests for normalizeHeaderNavItems utility
 */
describe('normalizeHeaderNavItems', () => {
  // Re-import the function to keep the test block self-contained
  let normalizeHeaderNavItems: typeof import('@/utilities/normalizeNavItems').normalizeHeaderNavItems

  beforeAll(async () => {
    const mod = await import('@/utilities/normalizeNavItems')
    normalizeHeaderNavItems = mod.normalizeHeaderNavItems
  })

  it('should return empty array when data is null', () => {
    expect(normalizeHeaderNavItems(null)).toEqual([])
  })

  it('should return empty array when data is undefined', () => {
    expect(normalizeHeaderNavItems(undefined)).toEqual([])
  })

  it('should normalise flat nav items without subItems', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/about', label: 'About', newTab: false },
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toEqual([{ href: '/about', label: 'About', newTab: false }])
    expect(result[0]).not.toHaveProperty('subItems')
  })

  it('should normalise nav item with subItems', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/clinics', label: 'Clinics', newTab: false },
          subItems: [
            { link: { type: 'custom', url: '/clinics/top', label: 'Top Rated', newTab: false } },
            { link: { type: 'custom', url: '/clinics/near', label: 'Near Me', newTab: true } },
          ],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toHaveLength(1)
    expect(result[0]?.subItems).toEqual([
      { href: '/clinics/top', label: 'Top Rated', newTab: false },
      { href: '/clinics/near', label: 'Near Me', newTab: true },
    ])
  })

  it('should omit subItems key when subItems array is empty', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/about', label: 'About', newTab: false },
          subItems: [],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toHaveLength(1)
    expect(result[0]).not.toHaveProperty('subItems')
  })

  it('should omit subItems key when subItems is null', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/about', label: 'About', newTab: false },
          subItems: null,
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toHaveLength(1)
    expect(result[0]).not.toHaveProperty('subItems')
  })

  it('should filter out invalid sub-items', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/clinics', label: 'Clinics', newTab: false },
          subItems: [
            { link: { type: 'custom', url: '/clinics/top', label: 'Top', newTab: false } },
            { link: { type: 'custom', url: '', label: 'Invalid', newTab: false } },
            { link: null },
          ],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result[0]?.subItems).toEqual([{ href: '/clinics/top', label: 'Top', newTab: false }])
  })

  it('should handle mixed flat and submenu items', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/clinics', label: 'Clinics', newTab: false },
          subItems: [{ link: { type: 'custom', url: '/clinics/all', label: 'All', newTab: false } }],
        },
        {
          link: { type: 'custom', url: '/contact', label: 'Contact', newTab: false },
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toHaveLength(2)
    expect(result[0]?.subItems).toHaveLength(1)
    expect(result[1]).not.toHaveProperty('subItems')
  })

  it('should handle reference links in subItems', () => {
    const data = {
      navItems: [
        {
          link: { type: 'custom', url: '/treatments', label: 'Treatments', newTab: false },
          subItems: [
            {
              link: {
                type: 'reference',
                reference: { relationTo: 'pages', value: { slug: 'dental' } },
                label: 'Dental',
                newTab: false,
              },
            },
          ],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result[0]?.subItems).toEqual([{ href: '/en/dental', label: 'Dental', newTab: false }])
  })

  it('should keep group items without href when they have valid subItems', () => {
    const data = {
      navItems: [
        {
          link: { type: 'group', label: 'Login', newTab: true },
          subItems: [
            { link: { type: 'custom', url: '/contact', label: 'Contact', newTab: false } },
            { link: { type: 'custom', url: '', label: 'Invalid', newTab: false } },
          ],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toEqual([
      {
        label: 'Login',
        newTab: false,
        subItems: [{ href: '/contact', label: 'Contact', newTab: false }],
      },
    ])
  })

  it('should preserve auth entries in header navigation when present in CMS data', () => {
    const data = {
      navItems: [
        { link: { type: 'custom', url: '/admin/login', label: 'Staff Login', newTab: false } },
        { link: { type: 'custom', url: '/login/patient', label: 'Login Patient', newTab: false } },
        { link: { type: 'custom', url: '/register/clinic', label: 'Register Your Clinic', newTab: false } },
        { link: { type: 'custom', url: '/register/patient', label: 'Register Patient', newTab: false } },
        {
          link: { type: 'group', label: 'Login', newTab: false },
          subItems: [
            { link: { type: 'custom', url: '/admin/login', label: 'Admin', newTab: false } },
            { link: { type: 'custom', url: '/login/patient', label: 'Patient', newTab: false } },
          ],
        },
        {
          link: { type: 'group', label: 'Register', newTab: false },
          subItems: [
            { link: { type: 'custom', url: '/register/clinic', label: 'Clinic', newTab: false } },
            { link: { type: 'custom', url: '/register/patient', label: 'Patient', newTab: false } },
          ],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toEqual([
      { href: '/admin/login', label: 'Staff Login', newTab: false },
      { href: '/login/patient', label: 'Login Patient', newTab: false },
      { href: '/register/clinic', label: 'Register Your Clinic', newTab: false },
      { href: '/register/patient', label: 'Register Patient', newTab: false },
      {
        label: 'Login',
        newTab: false,
        subItems: [
          { href: '/admin/login', label: 'Admin', newTab: false },
          { href: '/login/patient', label: 'Patient', newTab: false },
        ],
      },
      {
        label: 'Register',
        newTab: false,
        subItems: [
          { href: '/register/clinic', label: 'Clinic', newTab: false },
          { href: '/register/patient', label: 'Patient', newTab: false },
        ],
      },
    ])
  })

  it('should filter out group items without href when they have no subItems', () => {
    const data = {
      navItems: [
        {
          link: { type: 'group', label: 'Register', newTab: true },
          subItems: [],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result).toEqual([])
  })

  it('should always normalize group newTab to false', () => {
    const data = {
      navItems: [
        {
          link: { type: 'group', label: 'Services', newTab: true },
          subItems: [{ link: { type: 'custom', url: '/services/a', label: 'A', newTab: false } }],
        },
      ],
    }

    const result = normalizeHeaderNavItems(data)

    expect(result[0]?.newTab).toBe(false)
  })
})

describe('normalizeFooterNavGroups', () => {
  it('should always return the three default groups', () => {
    const result = normalizeFooterNavGroups(null)

    expect(result).toEqual([
      { title: 'About', items: [] },
      { title: 'Services', items: [] },
      {
        title: 'Information',
        items: [
          { href: '/privacy-policy', label: 'Privacy Policy', newTab: false, appearance: 'inline' },
          { href: '/imprint', label: 'Imprint', newTab: false, appearance: 'inline' },
        ],
      },
    ])
  })

  it('should map valid links per group and ignore invalid entries', () => {
    const result = normalizeFooterNavGroups({
      aboutLinks: [
        { link: { type: 'custom', url: '/partners/clinics', label: 'For Clinics', newTab: false } },
        { link: { type: 'custom', url: '', label: 'Invalid', newTab: false } },
      ],
      serviceLinks: [
        { link: { type: 'custom', url: '/admin/login', label: 'Staff Login', newTab: false } },
        { link: null },
      ],
      informationLinks: [
        {
          link: {
            type: 'reference',
            reference: { relationTo: 'pages', value: { slug: 'privacy-policy' } },
            label: 'Privacy Policy',
            newTab: false,
          },
        },
      ],
    })

    expect(result[0]).toEqual({
      title: 'About',
      items: [{ href: '/partners/clinics', label: 'For Clinics', newTab: false, appearance: 'inline' }],
    })
    expect(result[1]).toEqual({
      title: 'Services',
      items: [{ href: '/admin/login', label: 'Staff Login', newTab: false, appearance: 'inline' }],
    })
    expect(result[2]).toEqual({
      title: 'Information',
      items: [
        { href: '/privacy-policy', label: 'Privacy Policy', newTab: false, appearance: 'inline' },
        { href: '/imprint', label: 'Imprint', newTab: false, appearance: 'inline' },
      ],
    })
  })

  it('should append missing required legal links without duplicating existing entries', () => {
    const result = normalizeFooterNavGroups({
      informationLinks: [{ link: { type: 'custom', url: '/imprint', label: 'Imprint', newTab: false } }],
    })

    expect(result[2]).toEqual({
      title: 'Information',
      items: [
        { href: '/imprint', label: 'Imprint', newTab: false, appearance: 'inline' },
        { href: '/privacy-policy', label: 'Privacy Policy', newTab: false, appearance: 'inline' },
      ],
    })
  })

  it('should preserve auth entries in footer navigation when present in CMS data', () => {
    const result = normalizeFooterNavGroups({
      serviceLinks: [
        { link: { type: 'custom', url: '/login/patient', label: 'Login Patient', newTab: false } },
        { link: { type: 'custom', url: '/register/patient', label: 'Register Patient', newTab: false } },
        { link: { type: 'custom', url: '/admin/login', label: 'Staff Login', newTab: false } },
        { link: { type: 'custom', url: '/register/clinic', label: 'Register Your Clinic', newTab: false } },
      ],
    })

    expect(result[1]).toEqual({
      title: 'Services',
      items: [
        { href: '/login/patient', label: 'Login Patient', newTab: false, appearance: 'inline' },
        { href: '/register/patient', label: 'Register Patient', newTab: false, appearance: 'inline' },
        { href: '/admin/login', label: 'Staff Login', newTab: false, appearance: 'inline' },
        { href: '/register/clinic', label: 'Register Your Clinic', newTab: false, appearance: 'inline' },
      ],
    })
  })

  it('should treat required legal links with trailing slash as already present', () => {
    const result = normalizeFooterNavGroups({
      informationLinks: [{ link: { type: 'custom', url: '/privacy-policy/', label: 'Privacy Policy', newTab: false } }],
    })

    expect(result[2]).toEqual({
      title: 'Information',
      items: [
        { href: '/privacy-policy/', label: 'Privacy Policy', newTab: false, appearance: 'inline' },
        { href: '/imprint', label: 'Imprint', newTab: false, appearance: 'inline' },
      ],
    })
  })

  it('should canonicalize legacy privacy links without duplicating the required legal item', () => {
    const result = normalizeFooterNavGroups({
      informationLinks: [{ link: { type: 'custom', url: '/privacy', label: 'Privacy Policy', newTab: false } }],
    })

    expect(result[2]).toEqual({
      title: 'Information',
      items: [
        { href: '/privacy-policy', label: 'Privacy Policy', newTab: false, appearance: 'inline' },
        { href: '/imprint', label: 'Imprint', newTab: false, appearance: 'inline' },
      ],
    })
  })
})

describe('public CMS navigation', () => {
  it('links populated English references to their canonical routes in the header and footer', () => {
    const page = { type: 'reference', label: 'Team', reference: { relationTo: 'pages', value: { slug: 'team' } } }
    const post = { type: 'reference', label: 'News', reference: { relationTo: 'posts', value: { slug: 'news' } } }
    const header = normalizeHeaderNavItems({ navItems: [{ link: page, subItems: [{ link: post }] }] })
    const footer = normalizeFooterNavGroups({ aboutLinks: [{ link: page }, { link: post }] })

    expect(header[0]?.href).toBe('/en/team')
    expect(header[0]?.subItems?.[0]?.href).toBe('/en/posts/news')
    expect(footer[0]?.items.map(({ href }) => href)).toEqual(['/en/team', '/en/posts/news'])
  })
})

describe('published Page navigation fallback', () => {
  const row = (value: number | { id: number; title: string; slug: string }) => ({
    id: 'shared-translation-row',
    link: { type: 'reference', reference: { relationTo: 'pages', value }, label: 'Synthetic entry' },
  })
  const primary = row(42)
  const german = row({ id: 42, title: 'Synthetische Seite 179', slug: 'original-test-slug' })
  const english = row({ id: 42, title: 'Synthetic page 294', slug: 'translated-test-slug' })

  it('uses the preferred published translation or the alternate Page with its language marker', () => {
    expect(normalizeHeaderNavItems({ navItems: [english] }, 'en', { navItems: [german] })[0]).toMatchObject({
      href: '/en/translated-test-slug',
      hrefLang: 'en',
    })
    expect(normalizeHeaderNavItems({ navItems: [primary] }, 'en', { navItems: [german] })[0]).toMatchObject({
      href: '/original-test-slug',
      hrefLang: 'de',
      label: 'Synthetische Seite 179',
    })
    expect(normalizeFooterNavGroups({ aboutLinks: [primary] }, 'en', { aboutLinks: [german] })[0]?.items).toMatchObject(
      [{ href: '/original-test-slug', hrefLang: 'de' }],
    )
  })

  it('omits references to unpublished Pages and rejects a stale row from another Page', () => {
    expect(normalizeHeaderNavItems({ navItems: [primary] }, 'en', { navItems: [primary] })).toEqual([])
    const stale = row({ id: 99, title: 'Other synthetic entry', slug: 'distinct-page' })
    expect(normalizeHeaderNavItems({ navItems: [primary] }, 'en', { navItems: [stale] })).toEqual([])
  })
})
