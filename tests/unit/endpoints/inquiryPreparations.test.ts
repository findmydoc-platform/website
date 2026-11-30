import type { PayloadRequest } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { preparationPostHandler } from '@/endpoints/inquiryPreparations'

vi.mock('@/features/inquiryCommunication/service', () => ({
  preparePatientInquiry: vi.fn(async () => ({ status: 'saved-not-sent' })),
}))

const origin = 'https://preparation.test'

function request(collection: 'platformStaff' | 'clinicStaff' | 'patients') {
  return {
    headers: new Headers({ Origin: origin }),
    json: async () => ({}),
    url: `${origin}/api/patient/inquiry-preparations`,
    user: { id: 42, collection },
  } as PayloadRequest
}

describe('inquiry preparation entry point', () => {
  it.each(['platformStaff', 'clinicStaff'] as const)('offers private preparation with a %s session', async (role) => {
    const response = await preparationPostHandler(request(role))

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ status: 'saved-not-sent' })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('requires the direct inquiry path when a patient session is already active', async () => {
    expect((await preparationPostHandler(request('patients'))).status).toBe(401)
  })
})
