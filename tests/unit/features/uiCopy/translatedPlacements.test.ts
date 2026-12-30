import { expect, it } from 'vitest'

import { copyUsage } from '@/features/uiCopy/usage/registry'

it.each([
  ['website.home.testimonials.carousel', 'clinic-partners', 'partner-team', true],
  ['website.home.testimonials.slide', 'clinic-partners', 'partner-team', true],
  ['blog.archive.pagination.previous', 'clinic-partners', 'partner-team', true],
  ['blog.archive.pagination.next', 'clinic-partners', 'partner-team', true],
  ['website.listingComparison.details', 'listing-comparison', 'comparison-trust', true],
  ['website.listingComparison.details', 'listing-comparison', 'comparison-card', true],
  ['cookieConsent.newTab', 'listing-comparison', 'comparison-card', false],
] as const)('shows %s on %s in %s with its editing policy', (key, page, component, editable) => {
  const placements = copyUsage.filter(
    (entry) => entry.key === key && entry.page.id === page && entry.component.id === component,
  )
  expect(placements).toHaveLength(1)
  expect(placements[0]).toMatchObject({ editable, states: [{ id: page }] })
})
