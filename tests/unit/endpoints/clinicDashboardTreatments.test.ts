import { AssignmentRequired } from '@/features/clinicPairs/activation'
import type { PayloadRequest } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clinicDashboardDoctorTreatmentsGetHandler,
  clinicDashboardPairChangeHandler,
  clinicDashboardDoctorTreatmentsPostHandler,
  clinicDashboardTreatmentsGetHandler,
  clinicDashboardTreatmentsPatchHandler,
  clinicDashboardTreatmentsPostHandler,
} from '@/endpoints/clinicDashboardTreatments'
import { ClinicTreatmentServiceError } from '@/features/clinicDashboard/treatments/service'

const mocks = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  create: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/features/clinicDashboard/bootstrap', () => ({
  resolveClinicScopeBootstrap: mocks.bootstrap,
}))

vi.mock('@/features/clinicDashboard/treatments/service', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/clinicDashboard/treatments/service')>()
  return {
    ...original,
    createClinicTreatment: mocks.create,
    readClinicTreatmentSnapshot: mocks.read,
    updateClinicTreatment: mocks.update,
  }
})

const offering = {
  active: false,
  id: 'offering-1',
  priceEUR: 100,
  revision: '2026-08-13T10:00:00.000Z',
  treatment: { descriptionText: 'Description', id: 'treatment-1', name: 'Treatment' },
}

const request = (body?: unknown) =>
  ({
    headers: new Headers({ authorization: 'Bearer token', 'X-Findmydoc-Clinic-Scope-Contract': 'clinic-scope-v1' }),
    routeParams: { clinicId: '42' },
    searchParams: new URLSearchParams(),
    json: vi.fn(async () => body),
    payload: { logger: { error: vi.fn() } },
  }) as unknown as PayloadRequest

describe('Clinic Dashboard treatment endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.bootstrap.mockResolvedValue({
      status: 'success',
      data: {
        clinics: [
          {
            id: '42',
            name: 'Assigned clinic',
            capabilities: [
              'clinic-profile:view',
              'clinic-profile:edit',
              'clinic-treatments:view',
              'clinic-treatments:edit',
            ],
          },
        ],
      },
    })
    mocks.read.mockResolvedValue({ catalogue: [offering.treatment], offerings: [offering] })
    mocks.create.mockResolvedValue(offering)
    mocks.update.mockResolvedValue({ ...offering, active: true })
  })

  it('denies a foreign explicit clinic instead of using the local bootstrap clinic', async () => {
    const req = request()
    req.routeParams = { clinicId: '99' }
    expect((await clinicDashboardTreatmentsGetHandler(req)).status).toBe(403)
    expect(mocks.read).not.toHaveBeenCalled()
  })

  it('requires an explicit pair contract, treatment edit access and a scoped intent', async () => {
    const change = { kind: 'deactivateDoctor', doctorId: '42' }
    for (const header of [undefined, 'clinic-pairs-future']) {
      const valid = request({ change })
      if (header) valid.headers.set('X-Findmydoc-Clinic-Pairs-Contract', header)
      expect((await clinicDashboardPairChangeHandler(valid)).status).toBe(400)
    }
    const req = request({ change, affected: [] })
    req.headers.set('X-Findmydoc-Clinic-Pairs-Contract', 'clinic-pairs-v1')
    expect((await clinicDashboardPairChangeHandler(req)).status).toBe(400)
    mocks.bootstrap.mockResolvedValue({
      status: 'success',
      data: { clinics: [{ id: '42', capabilities: ['clinic-treatments:view'] }] },
    })
    const response = await clinicDashboardPairChangeHandler(req)
    expect(response.status).toBe(403)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('requires the selected clinic and explicit treatment permissions to read or assign offers', async () => {
    const body = { doctorId: '4', assignments: [{ offeringId: '2', specializationLevel: 'specialist' }] }
    const req = request(body)
    req.routeParams = { clinicId: '9' }
    expect((await clinicDashboardDoctorTreatmentsGetHandler(req)).status).toBe(403)
    req.routeParams = { clinicId: '42' }
    mocks.bootstrap.mockResolvedValue({
      status: 'success',
      data: { clinics: [{ id: '42', capabilities: ['clinic-treatments:view'] }] },
    })
    const denied = await clinicDashboardDoctorTreatmentsPostHandler(req)
    expect(denied.status).toBe(403)
    expect(denied.headers.get('cache-control')).toBe('private, no-store')
    req.headers.delete('X-Findmydoc-Clinic-Scope-Contract')
    expect((await clinicDashboardDoctorTreatmentsGetHandler(req)).status).toBe(400)
  })

  it.each([
    { doctorId: '4', assignments: [] },
    { doctorId: '4', assignments: [{ offeringId: '2' }] },
    { doctorId: '4', assignments: [{ treatmentId: '2', specializationLevel: 'specialist' }] },
    { doctorId: '4', assignments: [{ offeringId: '2', specializationLevel: 'expert' }] },
    { doctorId: '4', assignments: [{ offeringId: '2', specializationLevel: 'specialist', active: true }] },
    { doctorId: '4', assignments: [{ offeringId: '2', specializationLevel: 'specialist' }], remove: true },
  ])('rejects invalid additions and write-through fields in %o', async (body) => {
    const response = await clinicDashboardDoctorTreatmentsPostHandler(request(body))
    expect(response.status).toBe(400)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ error: { code: 'CLINIC_TREATMENT_INVALID_INPUT' } })
  })

  it('requires the scope contract and an explicit target rather than choosing the first clinic', async () => {
    const missing = request()
    missing.routeParams = {}
    expect((await clinicDashboardTreatmentsGetHandler(missing)).status).toBe(400)
    const legacy = request()
    legacy.headers.delete('X-Findmydoc-Clinic-Scope-Contract')
    expect((await clinicDashboardTreatmentsGetHandler(legacy)).status).toBe(400)
    expect(mocks.bootstrap).not.toHaveBeenCalled()
    expect(mocks.read).not.toHaveBeenCalled()
  })

  it('preserves a source mutation denial as private 403 for draft recovery', async () => {
    mocks.update.mockRejectedValueOnce(Object.assign(new Error('Synthetic source denial'), { status: 403 }))
    const req = request({ active: false, expectedRevision: offering.revision, offeringId: offering.id, priceEUR: 100 })
    const response = await clinicDashboardTreatmentsPatchHandler(req)
    expect(response.status).toBe(403)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(req.payload.logger.error).not.toHaveBeenCalled()
  })

  it('returns only the explicit current clinic snapshot with private-live headers', async () => {
    const response = await clinicDashboardTreatmentsGetHandler(request())

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('vary')).toBe(
      'Authorization, X-Findmydoc-Clinic-Scope-Contract, X-Findmydoc-Clinic-Treatments-Contract',
    )
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(), '42')
  })

  it('only exchanges clinic details through the negotiated treatments contract', async () => {
    const header = 'X-Findmydoc-Clinic-Treatments-Contract'
    const offerDetails = { summary: 'Two-visit assessment', includedServices: ['Visit', 'Plan'] }
    const detailed = { ...offering, offerDetails }
    mocks.read.mockResolvedValue({ catalogue: [offering.treatment], offerings: [detailed] })
    const legacy = await clinicDashboardTreatmentsGetHandler(request())
    await expect(legacy.json()).resolves.toEqual({ catalogue: [offering.treatment], offerings: [offering] })

    const current = request()
    current.headers.set(header, 'clinic-treatments-v2')
    const snapshot = await clinicDashboardTreatmentsGetHandler(current)
    await expect(snapshot.json()).resolves.toMatchObject({ offerings: [detailed] })
    expect(snapshot.headers.get('vary')).toContain(header)
    current.headers.append(header, 'clinic-treatments-v2')
    expect((await clinicDashboardTreatmentsGetHandler(current)).status).toBe(400)

    const create = request({ treatmentId: offering.treatment.id, priceEUR: 0, offerDetails })
    expect((await clinicDashboardTreatmentsPostHandler(create)).status).toBe(400)
    create.headers.set(header, 'clinic-treatments-v2')
    mocks.create.mockResolvedValue({ ...detailed, priceEUR: 0 })
    const saved = await clinicDashboardTreatmentsPostHandler(create)
    expect(saved.status).toBe(201)
    await expect(saved.json()).resolves.toMatchObject({ offerDetails, priceEUR: 0 })

    const update = request({
      active: false,
      offeringId: offering.id,
      expectedRevision: offering.revision,
      priceEUR: 0,
      offerDetails: { ...offerDetails, clinic: 99 },
    })
    update.headers.set(header, 'clinic-treatments-v2')
    expect((await clinicDashboardTreatmentsPatchHandler(update)).status).toBe(400)
  })

  it('creates a treatment inactive without accepting caller-controlled active state', async () => {
    const response = await clinicDashboardTreatmentsPostHandler(request({ priceEUR: 100, treatmentId: 'treatment-1' }))

    expect(response.status).toBe(201)
    expect(mocks.create).toHaveBeenCalledWith(expect.anything(), '42', {
      priceEUR: 100,
      treatmentId: 'treatment-1',
    })

    const rejected = await clinicDashboardTreatmentsPostHandler(
      request({ active: true, priceEUR: 100, treatmentId: 'treatment-1' }),
    )
    expect(rejected.status).toBe(400)
    expect(mocks.create).toHaveBeenCalledOnce()
  })

  it('returns an assignment error without exposing treatment details', async () => {
    mocks.update.mockRejectedValueOnce(new AssignmentRequired('clinictreatments'))
    const response = await clinicDashboardTreatmentsPatchHandler(
      request({ active: true, expectedRevision: offering.revision, offeringId: offering.id, priceEUR: 0 }),
    )
    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toEqual({ error: { code: 'ASSIGNMENT_REQUIRED' } })
  })

  it('requires an expected revision for updates and maps conflicts to 409', async () => {
    const input = {
      active: true,
      expectedRevision: offering.revision,
      offeringId: offering.id,
      priceEUR: 120,
    }
    const response = await clinicDashboardTreatmentsPatchHandler(request(input))
    expect(response.status).toBe(200)
    expect(mocks.update).toHaveBeenCalledWith(expect.anything(), '42', input)

    mocks.update.mockRejectedValueOnce(new ClinicTreatmentServiceError('conflict', 'changed'))
    const conflict = await clinicDashboardTreatmentsPatchHandler(request(input))
    expect(conflict.status).toBe(409)
    await expect(conflict.json()).resolves.toEqual({ error: { code: 'CLINIC_TREATMENT_CONFLICT' } })
  })

  it('reuses current principal authorization failures without calling the service', async () => {
    mocks.bootstrap.mockResolvedValue({ status: 'access-denied' })
    const response = await clinicDashboardTreatmentsGetHandler(request())

    expect(response.status).toBe(403)
    expect(mocks.read).not.toHaveBeenCalled()
  })

  it('requires the method-specific treatment capability', async () => {
    mocks.bootstrap.mockResolvedValue({
      status: 'success',
      data: {
        clinics: [{ id: '42', name: 'Assigned clinic', capabilities: ['clinic-treatments:view'] }],
      },
    })

    expect((await clinicDashboardTreatmentsGetHandler(request())).status).toBe(200)
    expect(
      (await clinicDashboardTreatmentsPostHandler(request({ priceEUR: 100, treatmentId: 'treatment-1' }))).status,
    ).toBe(403)
    expect(mocks.create).not.toHaveBeenCalled()
  })
})
