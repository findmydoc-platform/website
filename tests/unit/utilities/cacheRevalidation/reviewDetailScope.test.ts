import { expect, it } from 'vitest'

import { planRevalidation } from '@/utilities/cacheRevalidation'

it.each([
  { globalDetailImpact: false, globalTags: [] },
  { globalDetailImpact: true, globalTags: ['collection:reviews', 'surface:clinic-detail'] },
])(
  'refreshes both known clinics after a review move with global impact $globalDetailImpact',
  ({ globalDetailImpact, globalTags }) => {
    const plan = planRevalidation({
      kind: 'clinic-surface',
      collection: 'reviews',
      operation: 'related-update',
      source: { kind: 'payload-hook' },
      subject: {
        id: 99,
        status: 'approved',
        previousStatus: 'approved',
        clinicIds: [12],
        clinicSlugs: ['berlin-health'],
        previousClinicIds: [13],
        previousClinicSlugs: ['munich-care'],
        globalDetailImpact,
      },
    })

    expect(plan.tags).toEqual([
      'entity:reviews:99',
      ...globalTags,
      'surface:clinic-detail:12',
      'surface:clinic-detail:13',
      'slug:clinics:berlin-health',
      'slug:clinics:munich-care',
      'surface:listing-comparison',
      'surface:sitemap:pages',
    ])
    expect(plan.paths).toEqual([
      '/clinics/berlin-health',
      '/en/clinics/berlin-health',
      '/clinics/munich-care',
      '/en/clinics/munich-care',
    ])
  },
)

it.each([
  { clinicIds: [], clinicSlugs: [] },
  { clinicIds: [12], clinicSlugs: [] },
  { clinicIds: [12], clinicSlugs: ['berlin-health'], previousClinicIds: [13] },
  { clinicIds: [], clinicSlugs: ['berlin-health'], previousClinicIds: [13], previousClinicSlugs: ['munich-care'] },
])('keeps global review tags when clinic IDs and slugs are incomplete: %o', (identities) => {
  const plan = planRevalidation({
    kind: 'clinic-surface',
    collection: 'reviews',
    operation: 'related-update',
    source: { kind: 'payload-hook' },
    subject: { id: 99, status: 'approved', globalDetailImpact: false, ...identities },
  })

  expect(plan.tags).toEqual(
    expect.arrayContaining([
      'collection:reviews',
      'surface:clinic-detail',
      'surface:listing-comparison',
      'surface:sitemap:pages',
    ]),
  )
})

it('preserves global response invalidation even with a known clinic', () => {
  const plan = planRevalidation({
    kind: 'clinic-surface',
    collection: 'reviewResponses',
    operation: 'related-update',
    source: { kind: 'payload-hook' },
    subject: {
      id: 100,
      status: 'public',
      globalDetailImpact: false,
      clinicIds: [12],
      clinicSlugs: ['berlin-health'],
    },
  })

  expect(plan.tags).toEqual(expect.arrayContaining(['collection:reviewResponses', 'surface:clinic-detail']))
  expect(plan.paths).toEqual(['/clinics/berlin-health', '/en/clinics/berlin-health'])
})
