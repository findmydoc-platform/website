import type { PayloadRequest } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clinicDashboardProfileDraftPostHandler,
  clinicDashboardProfileDraftPutHandler,
  clinicDashboardProfileGetHandler,
} from '@/endpoints/clinicDashboardProfile'
import { ClinicProfileServiceError } from '@/features/clinicDashboard/profile/service'

const mocks = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  create: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
}))

vi.mock('@/features/clinicDashboard/authorization', () => ({
  revalidateClinicDashboardTargetRequest: mocks.bootstrap,
}))

vi.mock('@/features/clinicDashboard/profile/service', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/clinicDashboard/profile/service')>()
  return {
    ...original,
    createClinicProfileDraft: mocks.create,
    readClinicProfileSnapshot: mocks.read,
    saveClinicProfileDraft: mocks.save,
  }
})

const snapshot = {
  availableCities: [],
  published: {
    address: {
      country: { code: 'TR', name: 'Türkiye' },
      houseNumber: '1',
      street: 'Street',
      zipCode: '34000',
    },
    descriptionText: '',
    name: 'Clinic',
    revision: 0,
    supportedLanguages: ['english'],
  },
}

const request = (body?: unknown) =>
  ({
    headers: new Headers({ authorization: 'Bearer token', 'X-Findmydoc-Clinic-Scope-Contract': 'clinic-scope-v1' }),
    routeParams: { clinicId: '42' },
    json: vi.fn(async () => body),
    payload: {
      logger: {
        error: vi.fn(),
      },
    },
  }) as unknown as PayloadRequest

describe('Clinic Dashboard profile endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.bootstrap.mockResolvedValue({
      status: 'authorized',
      clinicId: '42',
    })
    mocks.read.mockResolvedValue(snapshot)
    mocks.create.mockResolvedValue(snapshot)
    mocks.save.mockResolvedValue(snapshot)
  })

  it('returns the explicit target clinic snapshot with private-live headers', async () => {
    const response = await clinicDashboardProfileGetHandler(request())

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('vary')).toBe(
      'Authorization, X-Findmydoc-Clinic-Dashboard-Contract, X-Findmydoc-Clinic-Scope-Contract, X-Findmydoc-Clinic-Profile-Contract',
    )
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(), '42')
  })

  it.each([undefined, 'foreign', '0'])('rejects invalid or missing clinic target %s', async (clinicId) => {
    const req = request()
    req.routeParams = { clinicId }
    expect((await clinicDashboardProfileGetHandler(req)).status).toBe(400)
    expect(mocks.read).not.toHaveBeenCalled()
  })

  it('requires the explicit clinic scope contract', async () => {
    const req = request()
    req.headers.delete('X-Findmydoc-Clinic-Scope-Contract')
    expect((await clinicDashboardProfileGetHandler(req)).status).toBe(400)
    expect(mocks.read).not.toHaveBeenCalled()
  })

  it('only shows visit information to callers that support the extended profile contract', async () => {
    const visitInformation = { facilities: { attributes: ['wifi'], accessibility: [] } }
    const published = { ...snapshot.published, visitInformation }
    const draft = { ...published, basePublishedRevision: 0, revision: 1 }
    mocks.read.mockResolvedValue({ ...snapshot, draft, published })

    const legacy = await clinicDashboardProfileGetHandler(request())
    await expect(legacy.json()).resolves.toEqual({
      ...snapshot,
      draft: { ...snapshot.published, basePublishedRevision: 0, revision: 1 },
    })
    const req = request()
    req.headers.set('X-Findmydoc-Clinic-Profile-Contract', 'clinic-profile-v2')
    const current = await clinicDashboardProfileGetHandler(req)
    await expect(current.json()).resolves.toEqual({ ...snapshot, draft, published })
    expect(current.headers.get('vary')).toContain('X-Findmydoc-Clinic-Profile-Contract')
  })

  it('does not accept a caller-provided clinic id', async () => {
    const response = await clinicDashboardProfileDraftPostHandler(
      request({
        clinicId: '99',
        expectedPublishedRevision: 0,
      }),
    )

    expect(response.status).toBe(400)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('creates a draft for the authorized path target only', async () => {
    const response = await clinicDashboardProfileDraftPostHandler(
      request({
        expectedPublishedRevision: 0,
      }),
    )

    expect(response.status).toBe(201)
    expect(mocks.create).toHaveBeenCalledWith(expect.anything(), '42', {
      expectedPublishedRevision: 0,
    })
  })

  it('maps optimistic-concurrency conflicts to 409', async () => {
    mocks.save.mockRejectedValue(new ClinicProfileServiceError('conflict', 'changed'))
    const response = await clinicDashboardProfileDraftPutHandler(
      request({
        draft: {
          address: { houseNumber: '', street: '', zipCode: '' },
          descriptionText: '',
          name: '',
          supportedLanguages: [],
        },
        expectedDraftRevision: 1,
        expectedPublishedRevision: 0,
      }),
    )

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toEqual({
      error: { code: 'CLINIC_PROFILE_CONFLICT' },
    })
  })

  it.each([
    ['clinic-profile-v2', ['wifi'], 0, 200],
    [undefined, ['wifi'], 0, 400],
    ['unknown-version', ['wifi'], 0, 400],
    ['clinic-profile-v2', ['airportTransfer'], 0, 400],
    ['clinic-profile-v2', ['wifi', 'wifi'], 0, 400],
    ['clinic-profile-v2', [], 1.5, 400],
    ['clinic-profile-v2', [], -1, 400],
  ] as const)(
    'checks the facilities contract for %s, %j, %s beds',
    async (version, attributes, inpatientBeds, status) => {
      const req = request({
        draft: {
          address: { houseNumber: '', street: '', zipCode: '' },
          descriptionText: '',
          name: '',
          supportedLanguages: [],
          visitInformation: {
            facilities: { attributes, accessibility: ['stepFreeEntrance', 'accessibleToilet'], inpatientBeds },
          },
        },
        expectedDraftRevision: 1,
        expectedPublishedRevision: 0,
      })
      if (version) req.headers.set('X-Findmydoc-Clinic-Profile-Contract', version)
      const response = await clinicDashboardProfileDraftPutHandler(req)
      expect(response.status).toBe(status)
    },
  )

  it.each([
    [0, ['arabic'], 200],
    [-1, [], 400],
    [1.5, [], 400],
    [35, ['invalid'], 400],
    [35, ['french', 'french'], 400],
  ] as const)(
    'checks travel time %s and written plan languages %j',
    async (airportTravelMinutes, writtenPlanLanguages, status) => {
      const req = request({
        draft: {
          address: { houseNumber: '', street: '', zipCode: '' },
          descriptionText: '',
          name: '',
          supportedLanguages: ['english'],
          visitInformation: {
            arrival: { airportTransfer: true, airportTravelMinutes, transferConditions: 'Reserve ahead' },
            internationalCare: {
              coordinationLanguages: [],
              writtenPlanLanguages,
              interpretationAvailable: true,
              interpretationLanguages: ['spanish'],
            },
          },
        },
        expectedDraftRevision: 1,
        expectedPublishedRevision: 0,
      })
      req.headers.set('X-Findmydoc-Clinic-Profile-Contract', 'clinic-profile-v2')
      const response = await clinicDashboardProfileDraftPutHandler(req)
      expect(response.status).toBe(status)
    },
  )

  it('reuses bootstrap authorization failures', async () => {
    mocks.bootstrap.mockResolvedValue({ status: 'access-denied' })

    const response = await clinicDashboardProfileGetHandler(request())

    expect(response.status).toBe(403)
    expect(mocks.read).not.toHaveBeenCalled()
  })
})
