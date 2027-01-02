import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadClinicReviews } from '@/features/clinicDetail/reviewDirectory'

const loadReviews = loadClinicReviews('/clinics/clinic')
const query = { page: 1, query: '', treatment: 'all', doctor: 'all', rating: 'all', sort: 'newest' }
const review = { id: '1', reviewDate: '2026-10-12', ratingValue: 4 }

describe('loadClinicReviews', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads text and placeholder reviews from a valid page', async () => {
    const page = {
      items: [
        {
          ...review,
          kind: 'text',
          authorName: 'Review author',
          comment: 'Review text',
          notice: { kind: 'context', text: 'Context notice' },
          doctor: { id: '42', publicName: 'Review doctor' },
          treatment: { id: '17', publicName: 'Review treatment' },
          response: { body: 'Clinic reply', clinicName: 'Review clinic', approvedAt: '2026-10-13' },
        },
        { ...review, id: '2', kind: 'placeholder' },
      ],
      page: 1,
      totalCount: 2,
    }
    vi.stubGlobal('fetch', async () => Response.json(page))

    await expect(loadReviews(query)).resolves.toEqual(page)
  })

  it('rejects a page with a text review missing its comment', async () => {
    const page = { items: [{ ...review, kind: 'text' }], page: 1, totalCount: 1 }
    vi.stubGlobal('fetch', async () => Response.json(page))

    await expect(loadReviews(query)).rejects.toThrow('Invalid review page.')
  })
})
