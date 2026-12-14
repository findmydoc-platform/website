import { describe, expect, it } from 'vitest'

import { isReservedPageSlug } from '@/utilities/contentLocalization'

describe('isReservedPageSlug', () => {
  it.each([
    ['de', 'en', true],
    ['de', 'en/team', true],
    ['de', 'english-team', false],
    ['en', 'posts', true],
    ['en', 'posts/article', true],
    ['en', 'posts/page/2', true],
    ['en', 'listing-comparison', true],
    ['en', 'login/patient', true],
    ['de', 'patient/favorites', true],
    ['en', 'patient/favorites', true],
    ['en', 'register/patient', true],
    ['en', 'auth/password/reset', true],
    ['en', 'auth/password/help', false],
    ['en', 'patient/inquiries', true],
    ['en', 'patient/inquiries/example', true],
    ['en', 'patient/inquiries/about/example', false],
    ['en', 'clinics/example', true],
    ['de', 'clinics/example', true],
    ['en', 'clinic-guide/example', false],
    [undefined, 'en/team', false],
  ] as const)('classifies %s slug %s consistently with outer slashes', (locale, slug, reserved) => {
    expect(isReservedPageSlug(slug, locale)).toBe(reserved)
    expect(isReservedPageSlug(`  //${slug}///  `, locale)).toBe(reserved)
  })

  it.each(['de', 'en'])('leaves empty and slash-only %s slugs unreserved', (locale) => {
    expect(isReservedPageSlug('', locale)).toBe(false)
    expect(isReservedPageSlug('  ///  ', locale)).toBe(false)
  })
})
