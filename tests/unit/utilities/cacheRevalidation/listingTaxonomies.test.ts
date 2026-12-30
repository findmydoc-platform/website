import { expect, it } from 'vitest'

import { planRevalidation } from '@/utilities/cacheRevalidation'

it.each([
  ['tags', ['listing-comparison', 'surface:sitemap:pages']],
  ['countries', ['clinic-detail', 'listing-comparison', 'surface:sitemap:pages']],
  ['accreditation', ['clinic-detail']],
] as const)('targets the public surfaces that display %s', (collection, expected) => {
  const plan = planRevalidation({
    kind: 'clinic-surface',
    collection,
    operation: 'related-update',
    source: { kind: 'payload-hook', id: `${collection}:19` },
    subject: { id: 19 },
  })

  expect(plan.surfaceIds).toEqual(expected)
  expect(plan.tags.includes('surface:listing-comparison')).toBe(collection !== 'accreditation')
})
