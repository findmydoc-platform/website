import { afterEach, describe, expect, it, vi } from 'vitest'

import { reportClinicReview } from '@/features/clinicDetail/reviewReport'

describe('reportClinicReview', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([201, 200])('confirms a report with a receipt and HTTP %i', async (status) => {
    vi.stubGlobal('fetch', async () => Response.json({ data: { status: 'received' } }, { status }))

    await expect(reportClinicReview('42', 'Duplicate review')).resolves.toBe('received')
  })

  it.each([{ status: 'received' }, { data: null }, { data: { status: 'pending' } }])(
    'rejects a successful response without a report receipt %j',
    async (body) => {
      vi.stubGlobal('fetch', async () => Response.json(body))

      await expect(reportClinicReview('42', 'Duplicate review')).resolves.toBe('failed')
    },
  )

  it('rejects a valid report receipt when the server returns HTTP 503', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: { status: 'received' } }, { status: 503 }))

    await expect(reportClinicReview('42', 'Duplicate review')).resolves.toBe('failed')
  })

  it.each([
    [400, 'invalid'],
    [401, 'reauthenticate'],
    [403, 'reauthenticate'],
    [404, 'unavailable'],
    [429, 'rateLimited'],
  ])('maps HTTP %i to %s', async (status, result) => {
    vi.stubGlobal('fetch', async () => new Response(null, { status }))

    await expect(reportClinicReview('42', 'Duplicate review')).resolves.toBe(result)
  })
})
