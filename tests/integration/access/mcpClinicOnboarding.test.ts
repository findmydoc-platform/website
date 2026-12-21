import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLocalReq, getPayload, type CollectionBeforeOperationHook, type Payload } from 'payload'

import config from '@payload-config'
import { bindAuthActions } from '@/auth/actions/lifecycle'
import * as authProvider from '@/auth/utilities/supaBaseServer'
import { openStorageCapability } from '@/features/transactionalEmail/capability'
import * as emailEnvironment from '@/features/transactionalEmail/environment'
import { recipientDigest } from '@/features/transactionalEmail/recipientBinding'
import { runOwnedTransaction } from '@/features/transactionalEmail/transactions'
import { readClinicAccessState } from '@/auth/utilities/clinicAccessState'
import { resolvePasswordResetTarget } from '@/auth/utilities/passwordResetTarget'
import {
  createInitialClinicSupabaseAccount,
  reconcileExistingClinicSupabaseAccount,
  setClinicSupabaseAccountAccess,
} from '@/auth/utilities/supabaseProvision'
import { replaceClinicStaffAssignment } from '@/features/clinicGroups/staffAssignments'
import { withMcpOnboardingWrite } from '@/features/clinicOnboarding/stagedWriteGuards'
import { cleanupClinicFixture } from '../../fixtures/cleanupTestEntities'
import { createPublicClinicFixture } from '../../fixtures/createPublicClinicFixture'
import { buildRichText } from '../../fixtures/richText'
import { sendMcpRequest } from '../../fixtures/mcpRequest'
import {
  asClinicScopedPayloadUser,
  asPayloadStaffUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPlatformTestUser,
  replaceClinicTestUserAssignment,
} from '../../fixtures/testUsers'

describe('MCP clinic onboarding', () => {
  let payload: Payload
  let specialtyId: number
  let previousClinicId: number
  let previousTreatmentId: number
  let ownerId: number
  let token: string
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const name = `MCP onboarding ${randomUUID()}`

  beforeAll(async () => {
    payload = await getPayload({ config })
    ownerId = (await createPlatformTestUser(payload, { emailPrefix: 'mcp-onboarding', createdStaffIds: staffIds })).id
    specialtyId = (
      await payload.create({
        collection: 'medical-specialties',
        data: { name: `${name} specialty`, iconKey: 'fallback' },
        overrideAccess: true,
      })
    ).id
    token = await createKey({ create: true, read: true, correct: true })
  })

  afterAll(async () => {
    if (!payload) return
    for (const id of keyIds) await payload.delete({ collection: 'payload-mcp-api-keys', id, overrideAccess: true })
    if (previousClinicId) await cleanupClinicFixture(payload, previousClinicId)
    if (previousTreatmentId) await payload.delete({ collection: 'treatments', id: previousTreatmentId })
    await cleanupTrackedUsers(payload, { staffIds })
  })

  async function createKey(
    clinicOnboardingTasks: { create?: boolean; read?: boolean; correct?: boolean; decide?: boolean },
    user = ownerId,
  ) {
    const apiKey = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      data: { user, enableAPIKey: true, apiKey, label: name, clinicOnboardingTasks },
      overrideAccess: true,
    })
    keyIds.push(key.id)
    return apiKey
  }

  async function call(
    name: string,
    args: Record<string, unknown>,
    bearer = token,
  ): Promise<{ data: unknown; error: unknown }> {
    const { result, error } = await sendMcpRequest(payload, bearer, {
      method: 'tools/call',
      params: { name, arguments: args },
    })
    if (error || result?.isError)
      return { data: undefined, error: result?.structuredContent ?? error?.message ?? result?.content?.[0]?.text }
    return { data: result?.structuredContent, error: undefined }
  }

  function intake() {
    return {
      requestKey: randomUUID(),
      staffMode: 'new_account',
      clinicName: `${name} ${randomUUID()}`,
      clinicWebsite: 'https://clinic.example.com',
      medicalSpecialtyIds: [specialtyId],
      contactFirstName: 'Ada',
      contactLastName: 'Test',
      contactEmail: `${randomUUID()}@example.com`,
      contactRole: 'Clinic Management',
    }
  }

  function stagedIds(data: unknown) {
    expect(data).toMatchObject({
      applicationId: expect.any(Number),
      clinicId: expect.any(Number),
      clinicStaffId: expect.any(Number),
      applicationRevision: expect.stringMatching(/^[a-f0-9]{64}$/u),
    })
    const ids = data as { applicationId: number; clinicId: number; clinicStaffId: number; applicationRevision: string }
    return ids
  }

  async function readRevision(applicationId: number) {
    return stagedIds((await call('readClinicOnboarding', { applicationId })).data).applicationRevision
  }

  async function decideInAdmin(applicationId: number, body: Record<string, unknown>, actorId?: number) {
    const endpoints = payload.collections.clinicApplications.config.endpoints
    const endpoint = (endpoints || []).find(
      (entry) => entry.path === '/:id/onboarding-decision' && entry.method === 'post',
    )
    if (!endpoint) throw new Error('Expected the clinic application Admin decision endpoint')
    const actor = actorId === undefined ? null : await payload.findByID({ collection: 'platformStaff', id: actorId })
    const req = await createLocalReq(
      {
        user: actor ? asPayloadStaffUser(actor) : undefined,
        req: {
          payloadAPI: 'REST',
          routeParams: { id: String(applicationId) },
          json: async () => body,
        },
      },
      payload,
    )
    return endpoint.handler(req)
  }

  it('ignores legacy onboarding grants in discovery and execution', async () => {
    const apiKey = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      data: {
        user: ownerId,
        enableAPIKey: true,
        apiKey,
        clinicOnboarding: { create: true, read: true, correct: true, decide: true },
      },
      overrideAccess: true,
    })
    keyIds.push(key.id)

    expect(await sendMcpRequest(payload, apiKey, { method: 'tools/list' })).toMatchObject({ result: { tools: [] } })
    expect((await call('stageClinicOnboarding', intake(), apiKey)).error).toBeDefined()
  })

  it('advertises only the onboarding tools granted to the key', async () => {
    const grants = [
      [{ create: true }, ['stageClinicOnboarding']],
      [{ read: true }, ['findEligibleClinicOnboardingStaff', 'readClinicOnboarding']],
      [{ correct: true }, ['correctClinicOnboarding']],
      [{ decide: true }, ['approveClinicOnboarding', 'rejectClinicOnboarding']],
    ] as const
    for (const [grant, expectedTools] of grants) {
      const key = await createKey(grant)
      const reply = await sendMcpRequest(payload, key, { method: 'tools/list' })
      expect(reply.result?.tools?.map(({ name }) => name).sort()).toEqual(expectedTools)
    }
  })

  it('looks up main medical specialties with a separately granted catalog', async () => {
    const apiKey = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      data: { user: ownerId, enableAPIKey: true, apiKey, referenceData: { specialties: true } },
      overrideAccess: true,
    })
    keyIds.push(key.id)
    const nested = await payload.create({
      collection: 'medical-specialties',
      data: { name: `${name} nested specialty`, iconKey: 'fallback', parentSpecialty: specialtyId },
      overrideAccess: true,
    })

    try {
      const discovery = await sendMcpRequest(payload, apiKey, { method: 'tools/list' })
      expect(discovery.result?.tools).toEqual([
        expect.objectContaining({
          name: 'searchReferenceData',
          inputSchema: expect.objectContaining({ properties: { action: { type: 'string', enum: ['specialties'] } } }),
        }),
      ])
      const search = { action: 'specialties', query: name }
      expect((await call('searchReferenceData', { ...search, mainOnly: true }, apiKey)).data).toEqual({
        catalog: 'specialties',
        items: [{ id: specialtyId, label: `${name} specialty` }],
        nextPage: null,
      })
      expect((await call('searchReferenceData', { ...search, id: nested.id, mainOnly: true }, apiKey)).data).toEqual({
        catalog: 'specialties',
        items: [],
        nextPage: null,
      })
      expect((await call('searchReferenceData', { ...search, id: nested.id }, apiKey)).data).toEqual({
        catalog: 'specialties',
        items: [{ id: nested.id, label: nested.name }],
        nextPage: null,
      })
      expect((await call('searchReferenceData', search)).error).toBeDefined()
    } finally {
      await payload.delete({ collection: 'medical-specialties', id: nested.id, overrideAccess: true })
    }
  })

  it('stages one private clinic and pending account and replays the same IDs', async () => {
    vi.mocked(createInitialClinicSupabaseAccount).mockClear()
    const input = intake()
    const first = await call('stageClinicOnboarding', input)
    expect(first.error).toBeUndefined()
    const ids = stagedIds(first.data)
    expect(first.data).toMatchObject({
      staffMode: 'new_account',
      decisionStatus: 'submitted',
      participationStatus: 'pending',
      accountSetupStatus: 'not_started',
      publicStatus: 'pending',
    })
    expect(await call('stageClinicOnboarding', input)).toEqual(first)
    expect(
      await payload.findByID({ collection: 'clinicStaff', id: ids.clinicStaffId, depth: 0, overrideAccess: true }),
    ).toMatchObject({ clinic: ids.clinicId, assignmentScope: 'local', email: input.contactEmail, status: 'pending' })
    const foundPublic = await payload.find({
      collection: 'clinics',
      where: { id: { equals: ids.clinicId } },
      overrideAccess: false,
    })
    expect(foundPublic.docs).toEqual([])
    expect(vi.mocked(createInitialClinicSupabaseAccount)).not.toHaveBeenCalled()
  })
  async function createActivatedStaff(firstName?: string) {
    if (!previousClinicId) {
      const country = await payload.create({
        collection: 'countries',
        data: { name: 'Fixture country', isoCode: 'DE', language: 'German', currency: 'EUR' },
        overrideAccess: true,
      })
      const city = await payload.create({
        collection: 'cities',
        data: { name: 'Fixture city', country: country.id, coordinates: [13.4, 52.5] },
        overrideAccess: true,
      })
      const treatment = await payload.create({
        collection: 'treatments',
        data: {
          name: 'Previous treatment',
          description: buildRichText('Prior service'),
          medicalSpecialty: specialtyId,
        },
      })
      previousTreatmentId = treatment.id
      const { clinic } = await createPublicClinicFixture(payload, city.id, {
        slugPrefix: 'previous-clinic',
        treatmentId: treatment.id,
      })
      previousClinicId = clinic.id
    }
    const staff = await createClinicTestUser(payload, {
      emailPrefix: randomUUID(),
      firstName,
      createdStaffIds: staffIds,
    })
    await asClinicScopedPayloadUser(payload, staff, previousClinicId)
    await replaceClinicTestUserAssignment(payload, staff.id, null)
    const activated = await payload.findByID({
      collection: 'clinicStaff',
      id: staff.id,
      depth: 0,
      overrideAccess: true,
    })
    if (!activated.email) throw new Error('Expected the activated fixture to have an email.')
    return { ...activated, email: activated.email }
  }

  function existingIntake(clinicStaffId: number) {
    const { contactFirstName: _first, contactLastName: _last, contactEmail: _email, ...input } = intake()
    return { ...input, staffMode: 'existing_account', clinicStaffId }
  }

  it('finds a readable activated unassigned account and stages only its selection', async () => {
    const staff = await createActivatedStaff()
    const lookup = { email: ` ${staff.email.toUpperCase()} ` }
    const createOnly = await createKey({ create: true })
    expect((await call('findEligibleClinicOnboardingStaff', lookup, createOnly)).error).toBeDefined()
    expect(await call('findEligibleClinicOnboardingStaff', lookup)).toEqual({
      data: {
        candidate: {
          clinicStaffId: staff.id,
          email: staff.email,
          firstName: staff.firstName,
          lastName: staff.lastName,
        },
      },
      error: undefined,
    })
    expect(
      (
        await call('stageClinicOnboarding', {
          ...existingIntake(staff.id),
          clinicStaffId: undefined,
          contactEmail: staff.email,
        })
      ).error,
    ).toBeDefined()
    const input = existingIntake(staff.id)
    const staged = await call('stageClinicOnboarding', input)
    expect(staged.data).toMatchObject({
      staffMode: 'existing_account',
      clinicStaffId: staff.id,
      decisionStatus: 'submitted',
      participationStatus: 'pending',
      accountSetupStatus: 'not_started',
      publicStatus: 'pending',
    })
    const { applicationId } = stagedIds(staged.data)
    expect(await call('stageClinicOnboarding', input)).toEqual(staged)
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      contactEmail: staff.email,
      contactFirstName: staff.firstName,
      contactLastName: staff.lastName,
    })
    expect(await payload.findByID({ collection: 'clinicStaff', id: staff.id, depth: 0, overrideAccess: true })).toEqual(
      staff,
    )
  })

  it('corrects the selected account and approves the original activated identity without an invitation', async () => {
    const original = await createActivatedStaff()
    const selected = await createActivatedStaff()
    const decisionKey = await createKey({ decide: true })
    const providerCalls = [
      vi.mocked(createInitialClinicSupabaseAccount),
      vi.mocked(reconcileExistingClinicSupabaseAccount),
      vi.mocked(setClinicSupabaseAccountAccess),
    ]
    providerCalls.forEach((mock) => mock.mockClear())
    const { applicationId, clinicId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', existingIntake(original.id))).data,
    )
    expect((await call('correctClinicOnboarding', { applicationId, contactEmail: selected.email })).error).toBeDefined()
    expect(
      await call('correctClinicOnboarding', { applicationId, clinicStaffId: selected.id, contactFirstName: 'Contact' }),
    ).toMatchObject({ data: { applicationId, clinicId, clinicStaffId: selected.id, decisionStatus: 'submitted' } })
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      contactEmail: selected.email,
      contactFirstName: 'Contact',
    })
    expect(
      await payload.findByID({ collection: 'clinicStaff', id: selected.id, depth: 0, overrideAccess: true }),
    ).toEqual(selected)
    const currentRevision = await readRevision(applicationId)
    expect(currentRevision).not.toBe(applicationRevision)
    expect((await call('approveClinicOnboarding', { applicationId }, decisionKey)).error).toBeDefined()
    expect(
      (await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).error,
    ).toBeDefined()
    expect(
      (
        await call(
          'rejectClinicOnboarding',
          { applicationId, applicationRevision, reason: 'Stale review.' },
          decisionKey,
        )
      ).error,
    ).toBeDefined()
    expect(await readClinicAccessState(payload, original.id)).toBeNull()
    expect(await readClinicAccessState(payload, selected.id)).toBeNull()
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      decisionStatus: 'submitted',
      participationStatus: 'pending',
      clinicStaffId: selected.id,
    })
    const approval = await call(
      'approveClinicOnboarding',
      { applicationId, applicationRevision: currentRevision },
      decisionKey,
    )
    expect(approval).toMatchObject({
      data: {
        clinicId,
        clinicStaffId: selected.id,
        decisionStatus: 'approved',
        accountSetupStatus: 'completed',
        participationStatus: 'approved',
        publicStatus: 'pending',
        invitationStatus: 'not_started',
      },
    })
    expect(
      await call(
        'approveClinicOnboarding',
        { applicationId, applicationRevision: await readRevision(applicationId) },
        decisionKey,
      ),
    ).toEqual(approval)
    expect(await readClinicAccessState(payload, selected.id)).toMatchObject({ clinic: { id: clinicId } })
    expect(
      await payload.findByID({ collection: 'clinicStaff', id: selected.id, depth: 0, overrideAccess: true }),
    ).toMatchObject({
      id: selected.id,
      firstName: selected.firstName,
      lastName: selected.lastName,
      email: selected.email,
      clinic: clinicId,
      group: null,
      assignmentScope: 'local',
      supabaseUserId: selected.supabaseUserId,
      activationReadiness: selected.activationReadiness,
      accountCompletion: selected.accountCompletion,
      authSync: selected.authSync,
      status: selected.status,
      onboardingKey: selected.onboardingKey,
      invitationAuthorizedAt: selected.invitationAuthorizedAt,
    })
    expect(
      await payload.findByID({ collection: 'clinicStaff', id: original.id, depth: 0, overrideAccess: true }),
    ).toEqual(original)
    providerCalls.forEach((mock) => expect(mock).not.toHaveBeenCalled())
  })

  it('keeps a missing primary contact first name correctable before assigning existing staff', async () => {
    const staff = await createActivatedStaff(' ')
    const { applicationId, clinicId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', existingIntake(staff.id))).data,
    )
    const decisionKey = await createKey({ decide: true })
    expect(
      (await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).error,
    ).toMatchObject({ code: 'conflict', reason: 'missing_contact_given_name', message: expect.any(String) })
    expect(await readClinicAccessState(payload, staff.id)).toBeNull()
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      decisionStatus: 'submitted',
      participationStatus: 'pending',
    })
    const corrected = stagedIds(
      (await call('correctClinicOnboarding', { applicationId, contactFirstName: 'Ada' })).data,
    )
    expect(
      await call(
        'approveClinicOnboarding',
        { applicationId, applicationRevision: corrected.applicationRevision },
        decisionKey,
      ),
    ).toMatchObject({
      data: { decisionStatus: 'approved', clinicStaffId: staff.id, clinicId },
    })
    expect(await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0 })).toMatchObject({
      internalPrimaryContact: { firstName: 'Ada' },
    })
    expect(await payload.findByID({ collection: 'clinicStaff', id: staff.id, depth: 0 })).toMatchObject({
      firstName: staff.firstName,
    })
  })

  it('keeps the reviewed assignment consistent when correction and approval race', async () => {
    const original = await createActivatedStaff()
    const replacement = await createActivatedStaff()
    const { applicationId, clinicId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', existingIntake(original.id))).data,
    )
    const decisionKey = await createKey({ decide: true })
    let arrivals = 0
    let release!: () => void
    let timer: ReturnType<typeof setTimeout>
    const gate = new Promise<void>((resolve, reject) => {
      release = resolve
      timer = setTimeout(() => reject(new Error('Clinic onboarding concurrency barrier timed out.')), 10_000)
    })
    const hooks = payload.collections.clinicApplications.config.hooks.beforeOperation
    const synchronize: CollectionBeforeOperationHook<'clinicApplications'> = async ({ args, operation }) => {
      if (operation !== 'update' || !('id' in args) || args.id !== applicationId) return
      arrivals++
      if (arrivals === 2) release()
      if (arrivals <= 2) await gate
    }
    hooks.unshift(synchronize)
    const [approval, correction] = await Promise.all([
      call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey),
      call('correctClinicOnboarding', { applicationId, clinicStaffId: replacement.id }),
    ]).finally(() => {
      hooks.splice(hooks.indexOf(synchronize), 1)
      clearTimeout(timer!)
      release()
    })
    expect(arrivals).toBeGreaterThanOrEqual(2)
    expect([approval, correction].filter(({ error }) => error !== undefined)).toHaveLength(1)
    const result = (await call('readClinicOnboarding', { applicationId })).data
    expect(await readClinicAccessState(payload, replacement.id)).toBeNull()
    if (approval.error === undefined) {
      expect(result).toMatchObject({ clinicStaffId: original.id, decisionStatus: 'approved' })
      expect(await readClinicAccessState(payload, original.id)).toMatchObject({ clinic: { id: clinicId } })
    } else {
      expect(result).toMatchObject({ clinicStaffId: replacement.id, decisionStatus: 'submitted' })
      expect(await readClinicAccessState(payload, original.id)).toBeNull()
    }
  })

  it('requires a fresh decision after the staged clinic joins a group', async () => {
    const staff = await createActivatedStaff()
    const { applicationId, clinicId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', existingIntake(staff.id))).data,
    )
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({ clinicGroupId: null })
    const owner = await payload.findByID({ collection: 'platformStaff', id: ownerId, overrideAccess: true })
    const req = await createLocalReq({ user: asPayloadStaffUser(owner), req: { payloadAPI: 'REST' } }, payload)
    const group = await payload.create({
      collection: 'clinicGroups',
      data: { name: `MCP group ${randomUUID()}` },
      overrideAccess: false,
      req,
    })
    await payload.update({ collection: 'clinics', id: clinicId, data: { group: group.id }, overrideAccess: false, req })

    const decisionKey = await createKey({ decide: true })
    const stale = { applicationId, applicationRevision }
    expect((await call('approveClinicOnboarding', stale, decisionKey)).error).toMatchObject({ code: 'conflict' })
    expect(
      (await call('rejectClinicOnboarding', { ...stale, reason: 'No longer available.' }, decisionKey)).error,
    ).toMatchObject({ code: 'conflict' })
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      clinicGroupId: group.id,
      decisionStatus: 'submitted',
      participationStatus: 'pending',
    })
    expect(await readClinicAccessState(payload, staff.id)).toBeNull()
    expect(
      await call(
        'approveClinicOnboarding',
        { applicationId, applicationRevision: await readRevision(applicationId) },
        decisionKey,
      ),
    ).toMatchObject({ data: { clinicGroupId: group.id, clinicStaffId: staff.id, decisionStatus: 'approved' } })
  })

  it('preserves an intervening group assignment and leaves the application open until rejection', async () => {
    const staff = await createActivatedStaff()
    const input = existingIntake(staff.id)
    const { applicationId, applicationRevision } = stagedIds((await call('stageClinicOnboarding', input)).data)
    const owner = await payload.findByID({ collection: 'platformStaff', id: ownerId, overrideAccess: true })
    const req = await createLocalReq({ user: asPayloadStaffUser(owner) }, payload)
    const group = await payload.create({
      collection: 'clinicGroups',
      data: { name: `MCP group ${randomUUID()}` },
      overrideAccess: false,
      req,
    })
    await replaceClinicStaffAssignment(req, staff.id, { scope: 'group', groupId: group.id })
    const grouped = await payload.findByID({ collection: 'clinicStaff', id: staff.id, depth: 0, overrideAccess: true })
    expect(await call('findEligibleClinicOnboardingStaff', { email: staff.email })).toMatchObject({
      data: { candidate: null },
    })
    expect((await call('stageClinicOnboarding', { ...input, requestKey: randomUUID() })).error).toBeDefined()
    expect((await call('correctClinicOnboarding', { applicationId, clinicStaffId: staff.id })).error).toBeDefined()
    const decisionKey = await createKey({ decide: true })
    expect(
      (await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).error,
    ).toBeDefined()
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      decisionStatus: 'submitted',
      accountSetupStatus: 'not_started',
      participationStatus: 'pending',
    })
    expect(
      await call(
        'rejectClinicOnboarding',
        { applicationId, applicationRevision, reason: 'No longer available.' },
        decisionKey,
      ),
    ).toMatchObject({
      data: { decisionStatus: 'rejected', participationStatus: 'rejected', invitationStatus: 'not_started' },
    })
    expect(await payload.findByID({ collection: 'clinicStaff', id: staff.id, depth: 0, overrideAccess: true })).toEqual(
      grouped,
    )
  })

  it('assigns an activated account to just one application when approval requests race', async () => {
    const staff = await createActivatedStaff()
    const first = stagedIds((await call('stageClinicOnboarding', existingIntake(staff.id))).data)
    const second = stagedIds((await call('stageClinicOnboarding', existingIntake(staff.id))).data)
    const decisionKey = await createKey({ decide: true })
    const [firstDecision, secondDecision] = await Promise.all([
      call(
        'approveClinicOnboarding',
        { applicationId: first.applicationId, applicationRevision: first.applicationRevision },
        decisionKey,
      ),
      call(
        'approveClinicOnboarding',
        { applicationId: second.applicationId, applicationRevision: second.applicationRevision },
        decisionKey,
      ),
    ])
    expect([firstDecision, secondDecision].filter(({ error }) => error !== undefined)).toHaveLength(1)
    const [winner, open] = firstDecision.error === undefined ? [first, second] : [second, first]
    expect(await readClinicAccessState(payload, staff.id)).toMatchObject({ clinic: { id: winner.clinicId } })
    expect((await call('readClinicOnboarding', { applicationId: open.applicationId })).data).toMatchObject({
      decisionStatus: 'submitted',
      participationStatus: 'pending',
    })
  })

  it('returns one set of records for simultaneous calls with the same request key', async () => {
    const input = intake()
    const [first, second] = await Promise.all([
      call('stageClinicOnboarding', input),
      call('stageClinicOnboarding', input),
    ])
    stagedIds(first.data)
    expect(second).toEqual(first)
  })

  it('keeps one new staff reservation when different staging requests race for an email', async () => {
    const first = intake()
    const second = { ...intake(), contactEmail: first.contactEmail }
    const results = await Promise.all([call('stageClinicOnboarding', first), call('stageClinicOnboarding', second)])
    const accepted = results.filter(({ error }) => error === undefined)
    expect(accepted).toHaveLength(1)
    const { applicationId, clinicId, clinicStaffId } = stagedIds(accepted[0]?.data)
    const matchingApplications = await payload.find({
      collection: 'clinicApplications',
      where: { contactEmail: { equals: first.contactEmail } },
      depth: 0,
    })
    expect(matchingApplications.docs).toEqual([
      expect.objectContaining({
        id: applicationId,
        linkedRecords: { clinic: clinicId, clinicStaff: clinicStaffId, processedAt: null },
      }),
    ])
    const matchingClinics = await payload.find({
      collection: 'clinics',
      where: { name: { in: [first.clinicName, second.clinicName] } },
      depth: 0,
    })
    expect(matchingClinics.docs.map(({ id }) => id)).toEqual([clinicId])
    const matchingStaff = await payload.find({
      collection: 'clinicStaff',
      where: { email: { equals: first.contactEmail } },
      depth: 0,
    })
    expect(matchingStaff.docs.map(({ id }) => id)).toEqual([clinicStaffId])
  })

  it('rejects native approval or deletion of a staged application and approval of its initial account', async () => {
    const { applicationId, clinicStaffId } = stagedIds((await call('stageClinicOnboarding', intake())).data)
    const owner = await payload.findByID({ collection: 'platformStaff', id: ownerId, overrideAccess: true })
    const req = await createLocalReq({ user: asPayloadStaffUser(owner), req: { payloadAPI: 'REST' } }, payload)
    await expect(
      payload.delete({ collection: 'clinicApplications', id: applicationId, overrideAccess: false, req }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      payload.update({
        collection: 'clinicApplications',
        id: applicationId,
        data: { status: 'approved' },
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      payload.update({
        collection: 'clinicStaff',
        id: clinicStaffId,
        data: { status: 'approved' },
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({ status: 409 })
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      decisionStatus: 'submitted',
      accountSetupStatus: 'not_started',
    })
  })

  it('requires separate grants and the key owner’s current clinic creation access', async () => {
    const input = intake()
    const readOnly = await createKey({ read: true })
    expect((await call('stageClinicOnboarding', input, readOnly)).error).toBeDefined()

    const editor = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-onboarding-editor',
      createdStaffIds: staffIds,
    })
    await payload.update({
      collection: 'platformStaff',
      id: editor.id,
      data: { role: 'content-manager' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })
    const editorKey = await createKey({ create: true }, editor.id)
    expect((await call('stageClinicOnboarding', input, editorKey)).error).toBeDefined()
    const created = await call('stageClinicOnboarding', input)
    const { applicationId } = stagedIds(created.data)
    expect((await call('readClinicOnboarding', { applicationId }, readOnly)).data).toMatchObject({
      applicationId,
      clinicName: input.clinicName,
      contactEmail: input.contactEmail,
    })
    expect(
      (await call('correctClinicOnboarding', { applicationId, contactEmail: 'denied@example.com' }, readOnly)).error,
    ).toBeDefined()
    const legacyKey = await createKey({})
    expect((await call('readClinicOnboarding', { applicationId }, legacyKey)).error).toBeDefined()
  })

  it('denies a still-enabled decision key after its owner loses clinic management access', async () => {
    const { applicationId, clinicStaffId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', intake())).data,
    )
    const reviewer = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-onboarding-revoked-reviewer',
      createdStaffIds: staffIds,
    })
    const decisionKey = await createKey({ decide: true }, reviewer.id)
    await payload.update({
      collection: 'platformStaff',
      id: reviewer.id,
      data: { role: 'content-manager' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })

    const provision = vi.mocked(createInitialClinicSupabaseAccount)
    provision.mockClear()
    const revision = { applicationId, applicationRevision }
    expect((await call('approveClinicOnboarding', revision, decisionKey)).error).toBeDefined()
    expect(
      (await call('rejectClinicOnboarding', { ...revision, reason: 'Withdrawn.' }, decisionKey)).error,
    ).toBeDefined()
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      applicationRevision,
      decisionStatus: 'submitted',
      participationStatus: 'pending',
      accountSetupStatus: 'not_started',
    })
    expect(await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })).toMatchObject({
      status: 'pending',
      invitationAuthorizedAt: null,
    })
    expect(provision).not.toHaveBeenCalled()
  })

  it('requires the decision grant and rejects an open application without preparing an account', async () => {
    vi.mocked(createInitialClinicSupabaseAccount).mockClear()
    const { applicationId, clinicId, clinicStaffId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', intake())).data,
    )
    const reason = 'The clinic withdrew its request.'
    const decisionKey = await createKey({ decide: true })
    expect((await call('approveClinicOnboarding', { applicationId, applicationRevision })).error).toBeDefined()
    expect((await call('rejectClinicOnboarding', { applicationId, applicationRevision, reason })).error).toBeDefined()
    expect(
      (await call('rejectClinicOnboarding', { applicationId, applicationRevision, reason: ' ' }, decisionKey)).error,
    ).toBeDefined()
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
      decisionStatus: 'submitted',
      participationStatus: 'pending',
    })

    expect(
      await call('rejectClinicOnboarding', { applicationId, applicationRevision, reason }, decisionKey),
    ).toMatchObject({
      data: {
        applicationId,
        clinicId,
        clinicStaffId,
        decisionStatus: 'rejected',
        participationStatus: 'rejected',
        accountSetupStatus: 'not_started',
        publicStatus: 'pending',
      },
    })
    expect(
      (await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).error,
    ).toBeDefined()
    expect(await payload.findByID({ collection: 'clinicApplications', id: applicationId, depth: 0 })).toMatchObject({
      reviewNotes: reason,
    })
    const clinicStaff = await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })
    expect(clinicStaff.status).toBe('pending')
    expect(clinicStaff.supabaseUserId).toBeFalsy()
    expect(clinicStaff.invitationAuthorizedAt).toBeFalsy()
    expect(vi.mocked(createInitialClinicSupabaseAccount)).not.toHaveBeenCalled()
  })

  it('lets authorized Admin staff decide the reviewed revision after MCP staging is disabled', async () => {
    const staff = await createActivatedStaff()
    const stagingKey = await createKey({ create: true, read: true, decide: true })
    const { applicationId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', existingIntake(staff.id), stagingKey)).data,
    )
    const keyId = keyIds.at(-1)!
    await payload.update({ collection: 'payload-mcp-api-keys', id: keyId, data: { enableAPIKey: false } })

    const decide = (revision: string, actorId?: number) =>
      decideInAdmin(applicationId, { outcome: 'approved', applicationRevision: revision }, actorId)
    const contentManager = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-admin-recovery-content-manager',
      createdStaffIds: staffIds,
    })
    await payload.update({
      collection: 'platformStaff',
      id: contentManager.id,
      data: { role: 'content-manager' },
      context: { trustedPlatformStaffOps: true },
    })

    await expect(decide(applicationRevision)).rejects.toMatchObject({ status: 403 })
    await expect(decide(applicationRevision, contentManager.id)).rejects.toMatchObject({ status: 403 })
    await expect(decide('0'.repeat(64), ownerId)).rejects.toMatchObject({ status: 409 })
    const approved = await decide(applicationRevision, ownerId)
    expect(approved.status).toBe(200)
    expect(await approved.json()).toMatchObject({
      applicationId,
      clinicStaffId: staff.id,
      decisionStatus: 'approved',
      accountSetupStatus: 'completed',
      invitationStatus: 'not_started',
    })
  })

  it('releases a rejected new-account email without losing the original audit link', async () => {
    const input = intake()
    const original = stagedIds((await call('stageClinicOnboarding', input)).data)
    const decisionKey = await createKey({ decide: true })
    const reason = 'The first application was withdrawn.'
    expect(
      await call(
        'rejectClinicOnboarding',
        {
          applicationId: original.applicationId,
          applicationRevision: original.applicationRevision,
          reason,
        },
        decisionKey,
      ),
    ).toMatchObject({ data: { decisionStatus: 'rejected' } })
    expect(await resolvePasswordResetTarget(payload, input.contactEmail)).toBe('website')

    const replacement = stagedIds((await call('stageClinicOnboarding', { ...input, requestKey: randomUUID() })).data)
    expect(replacement.clinicStaffId).not.toBe(original.clinicStaffId)
    expect(
      await call(
        'approveClinicOnboarding',
        {
          applicationId: replacement.applicationId,
          applicationRevision: replacement.applicationRevision,
        },
        decisionKey,
      ),
    ).toMatchObject({ data: { accountSetupStatus: 'completed' } })
    expect(await resolvePasswordResetTarget(payload, input.contactEmail)).toBe('dashboard')
    expect(
      await payload.findByID({ collection: 'clinicApplications', id: original.applicationId, depth: 0 }),
    ).toMatchObject({
      contactEmail: input.contactEmail,
      status: 'rejected',
      reviewNotes: reason,
      linkedRecords: { clinic: original.clinicId, clinicStaff: original.clinicStaffId },
    })
    expect(await payload.findByID({ collection: 'clinicStaff', id: original.clinicStaffId, depth: 0 })).toMatchObject({
      status: 'pending',
      supabaseUserId: null,
      invitationAuthorizedAt: null,
    })
  })

  it('releases an email from an older rejected application after native deletion of its clinic', async () => {
    const input = intake()
    const { applicationId, clinicId, clinicStaffId } = stagedIds((await call('stageClinicOnboarding', input)).data)
    const owner = await payload.findByID({ collection: 'platformStaff', id: ownerId, overrideAccess: true })
    const req = await createLocalReq({ user: asPayloadStaffUser(owner) }, payload)
    const reason = 'Rejected before rejected applications released staff emails.'
    await withMcpOnboardingWrite(req, { clinicId }, () =>
      payload.update({ collection: 'clinics', id: clinicId, data: { participationStatus: 'rejected' }, req }),
    )
    await withMcpOnboardingWrite(req, { applicationId }, () =>
      payload.update({
        collection: 'clinicApplications',
        id: applicationId,
        data: { status: 'rejected', reviewNotes: reason },
        req,
      }),
    )
    await payload.delete({ collection: 'clinics', id: clinicId, overrideAccess: false, req })
    expect(await payload.findByID({ collection: 'clinics', id: clinicId, disableErrors: true, trash: true })).toBeNull()
    expect(await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })).toMatchObject({
      clinic: null,
      email: input.contactEmail,
    })
    expect(await payload.findByID({ collection: 'clinicApplications', id: applicationId, depth: 0 })).toMatchObject({
      linkedRecords: { clinic: null, clinicStaff: clinicStaffId },
    })

    const unrelated = await payload.create({
      collection: 'clinics',
      data: { name: 'Unrelated clinic', slug: `unrelated-${randomUUID()}`, status: 'draft' },
      req,
    })
    const setApplicationClinic = (clinic: number | null) =>
      withMcpOnboardingWrite(req, { applicationId }, () =>
        payload.update({
          collection: 'clinicApplications',
          id: applicationId,
          data: { linkedRecords: { clinic, clinicStaff: clinicStaffId } },
          req,
        }),
      )
    await setApplicationClinic(unrelated.id)
    expect((await call('stageClinicOnboarding', { ...input, requestKey: randomUUID() })).error).toBeDefined()
    expect(await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })).toMatchObject({
      email: input.contactEmail,
    })
    await setApplicationClinic(null)

    const replacement = await call('stageClinicOnboarding', { ...input, requestKey: randomUUID() })
    expect(replacement.error).toBeUndefined()
    expect(stagedIds(replacement.data).clinicStaffId).not.toBe(clinicStaffId)
    expect(await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })).toMatchObject({
      assignmentScope: 'unassigned',
      clinic: null,
      email: null,
      status: 'pending',
    })
    expect(await payload.findByID({ collection: 'clinicApplications', id: applicationId, depth: 0 })).toMatchObject({
      contactEmail: input.contactEmail,
      linkedRecords: { clinic: null, clinicStaff: clinicStaffId },
      reviewNotes: reason,
      status: 'rejected',
    })
  })

  it('records an onboarding rejection after the clinic’s public status is rejected', async () => {
    const { applicationId, clinicId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', intake())).data,
    )
    const owner = await payload.findByID({ collection: 'platformStaff', id: ownerId, overrideAccess: true })
    const req = await createLocalReq({ user: asPayloadStaffUser(owner), req: { payloadAPI: 'REST' } }, payload)
    await payload.update({
      collection: 'clinics',
      id: clinicId,
      data: { status: 'rejected' },
      overrideAccess: false,
      req,
    })
    const decisionKey = await createKey({ decide: true })
    expect(
      (await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).error,
    ).toBeDefined()
    const reason = 'Participation declined after profile review.'
    expect(
      await call('rejectClinicOnboarding', { applicationId, applicationRevision, reason }, decisionKey),
    ).toMatchObject({
      data: { decisionStatus: 'rejected', participationStatus: 'rejected', publicStatus: 'rejected' },
    })
    expect(await payload.findByID({ collection: 'clinicApplications', id: applicationId, depth: 0 })).toMatchObject({
      reviewNotes: reason,
    })
  })

  it('keeps an approval after provider failure and retries the same account and invitation', async () => {
    const input = intake()
    const { applicationId, clinicId, clinicStaffId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', input)).data,
    )
    const decisionKey = await createKey({ decide: true })
    const subject = randomUUID()
    const provision = vi.mocked(createInitialClinicSupabaseAccount)
    provision.mockClear()
    let providerCallsAfterCommit = 0
    const expectCommittedApproval = async () => {
      expect(await payload.findByID({ collection: 'clinicApplications', id: applicationId, depth: 0 })).toMatchObject({
        status: 'approved',
      })
      expect(await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0 })).toMatchObject({
        participationStatus: 'approved',
        status: 'pending',
      })
      expect(await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })).toMatchObject({
        status: 'approved',
      })
      providerCallsAfterCommit++
    }
    provision
      .mockImplementationOnce(async () => {
        await expectCommittedApproval()
        throw new Error('provider failure fixture')
      })
      .mockImplementationOnce(async () => {
        await expectCommittedApproval()
        return subject
      })

    expect(await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).toMatchObject({
      data: {
        applicationId,
        clinicId,
        clinicStaffId,
        decisionStatus: 'approved',
        participationStatus: 'approved',
        accountSetupStatus: 'failed',
        accountSetupErrorCode: 'auth_failed',
        invitationStatus: 'not_started',
        publicStatus: 'pending',
      },
    })
    expect(providerCallsAfterCommit).toBe(1)
    expect(
      (
        await call(
          'rejectClinicOnboarding',
          { applicationId, applicationRevision: await readRevision(applicationId), reason: 'Already approved.' },
          decisionKey,
        )
      ).error,
    ).toBeDefined()

    expect(
      (await call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)).error,
    ).toBeDefined()
    const hostedEnvironment = vi
      .spyOn(emailEnvironment, 'resolveTransactionalEmailEnvironment')
      .mockReturnValue('preview')
    const emailAcceptance = vi
      .spyOn(emailEnvironment, 'selectTransactionalEmailAcceptanceRuntime')
      .mockReturnValue({ environment: 'preview', digestRecipient: recipientDigest })
    type AdminClient = Awaited<ReturnType<typeof authProvider.createAdminClient>>
    const getUserById = vi.fn<AdminClient['auth']['admin']['getUserById']>().mockResolvedValue({
      data: {
        user: {
          id: subject,
          email: input.contactEmail,
          app_metadata: { user_type: 'clinic', onboarding_key: `clinic-application:${applicationId}` },
          user_metadata: {},
          aud: 'authenticated',
          created_at: new Date().toISOString(),
        },
      },
      error: null,
    })
    const admin = { auth: { admin: { getUserById } } } as unknown as AdminClient
    const provider = vi.spyOn(authProvider, 'createAdminClient').mockResolvedValue(admin)

    try {
      const expected = {
        applicationId,
        clinicId,
        clinicStaffId,
        decisionStatus: 'approved',
        accountSetupStatus: 'completed',
        invitationStatus: 'prepared',
      }
      const retryApproval = async () =>
        call(
          'approveClinicOnboarding',
          { applicationId, applicationRevision: await readRevision(applicationId) },
          decisionKey,
        )

      const adminRetry = await decideInAdmin(
        applicationId,
        {
          outcome: 'approved',
          applicationRevision: await readRevision(applicationId),
        },
        ownerId,
      )
      expect(adminRetry.status).toBe(200)
      expect(await adminRetry.json()).toMatchObject(expected)
      expect(
        await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0, overrideAccess: true }),
      ).toMatchObject({
        clinic: clinicId,
        status: 'approved',
        supabaseUserId: subject,
        authSync: { status: 'synced' },
        invitationAuthorizedAt: expect.any(String),
      })
      expect(await readClinicAccessState(payload, clinicStaffId)).toBeNull()
      expect(
        (await payload.find({ collection: 'clinics', where: { id: { equals: clinicId } }, overrideAccess: false }))
          .docs,
      ).toEqual([])

      const req = await createLocalReq({}, payload)
      const actions = bindAuthActions(req, { environment: 'preview' })
      const readInvitations = async () =>
        (await actions.liveClinicInvitations()).filter((action) => action.supabaseSubject === subject)

      const invitations = await readInvitations()
      expect(invitations).toEqual([
        expect.objectContaining({
          actionType: 'clinic-invitation',
          state: 'active',
          principal: { relationTo: 'clinicStaff', value: clinicStaffId },
        }),
      ])
      const reference = `v1|auth-action|${invitations[0]!.id}`
      const readDispatches = () =>
        runOwnedTransaction(req, async (_, transactionID) => {
          const capability = openStorageCapability(transactionID)
          try {
            const scoped = await createLocalReq({ context: capability.context, req: { transactionID } }, payload)
            return (
              await payload.find({
                collection: 'transactionalEmailOutbox',
                req: scoped,
                overrideAccess: true,
                depth: 0,
                where: { operationReference: { equals: reference } },
              })
            ).docs
          } finally {
            capability.close()
          }
        })
      const dispatches = await readDispatches()
      expect(dispatches).toEqual([expect.objectContaining({ commandType: 'auth.invitation' })])

      expect(await retryApproval()).toMatchObject({ data: expected })
      expect((await readInvitations()).map(({ id }) => id)).toEqual(invitations.map(({ id }) => id))
      expect((await readDispatches()).map(({ id }) => id)).toEqual(dispatches.map(({ id }) => id))
    } finally {
      provider.mockRestore()
      emailAcceptance.mockRestore()
      hostedEnvironment.mockRestore()
    }
    expect(provision).toHaveBeenCalledTimes(2)
    expect(providerCallsAfterCommit).toBe(2)
    expect(provision).toHaveBeenCalledWith(
      expect.objectContaining({ email: input.contactEmail, onboardingKey: `clinic-application:${applicationId}` }),
      expect.anything(),
    )
  })

  it('keeps provider I/O outside the clinic barrier and discards a binding after suspension', async () => {
    const input = intake()
    const { applicationId, clinicId, clinicStaffId, applicationRevision } = stagedIds(
      (await call('stageClinicOnboarding', input)).data,
    )
    const decisionKey = await createKey({ decide: true })
    const owner = await payload.findByID({ collection: 'platformStaff', id: ownerId })
    const req = await createLocalReq({ user: asPayloadStaffUser(owner), req: { payloadAPI: 'REST' } }, payload)
    let markProviderStarted!: () => void
    const providerStarted = new Promise<void>((resolve) => {
      markProviderStarted = resolve
    })
    let releaseProvider!: (subject: string) => void
    const providerResponse = new Promise<string>((resolve) => {
      releaseProvider = resolve
    })
    const provision = vi.mocked(createInitialClinicSupabaseAccount)
    provision.mockImplementationOnce(() => {
      markProviderStarted()
      return providerResponse
    })

    const approval = call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey)
    await Promise.race([
      providerStarted,
      approval.then(() => {
        throw new Error('Approval completed before preparing the provider identity.')
      }),
    ])
    const suspension = payload.update({
      collection: 'clinics',
      id: clinicId,
      data: { participationStatus: 'disabled' },
      overrideAccess: false,
      req,
    })
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const suspensionCompleted = await Promise.race([
        suspension.then(() => true),
        new Promise<boolean>((resolve) => {
          timeout = setTimeout(() => resolve(false), 2_000)
        }),
      ])
      expect(suspensionCompleted).toBe(true)
    } finally {
      clearTimeout(timeout)
      releaseProvider(randomUUID())
      await Promise.all([approval, suspension])
    }
    expect((await approval).error).toBeDefined()
    expect(await payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0 })).toMatchObject({
      supabaseUserId: null,
      invitationAuthorizedAt: null,
    })
    expect(await readClinicAccessState(payload, clinicStaffId)).toBeNull()
  })

  it('allows just one decision when approval and rejection race', async () => {
    const { applicationId, applicationRevision } = stagedIds((await call('stageClinicOnboarding', intake())).data)
    const decisionKey = await createKey({ decide: true })
    const [approved, rejected] = await Promise.all([
      call('approveClinicOnboarding', { applicationId, applicationRevision }, decisionKey),
      call(
        'rejectClinicOnboarding',
        { applicationId, applicationRevision, reason: 'The request was withdrawn.' },
        decisionKey,
      ),
    ])
    expect([approved, rejected].filter(({ error }) => error !== undefined)).toHaveLength(1)
    const decided = (await call('readClinicOnboarding', { applicationId })).data
    expect(decided).toMatchObject({
      decisionStatus: approved.error === undefined ? 'approved' : 'rejected',
      publicStatus: 'pending',
    })
  })

  it('corrects the first contact and account together in an open application', async () => {
    const input = intake()
    const { applicationId, clinicId, clinicStaffId } = stagedIds((await call('stageClinicOnboarding', input)).data)
    const contactEmail = `${randomUUID()}@example.com`
    expect(
      await call('correctClinicOnboarding', { applicationId, contactEmail: contactEmail.toUpperCase() }),
    ).toMatchObject({ data: { applicationId, clinicId, clinicStaffId, decisionStatus: 'submitted' } })
    expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({ applicationId, contactEmail })
    const [clinic, staff] = await Promise.all([
      payload.findByID({ collection: 'clinics', id: clinicId, depth: 0, overrideAccess: true }),
      payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0, overrideAccess: true }),
    ])
    expect(clinic.internalPrimaryContact?.email).toBe(contactEmail)
    expect(staff.email).toBe(contactEmail)
    expect((await call('stageClinicOnboarding', input)).data).toMatchObject({ applicationId, clinicId, clinicStaffId })
  })

  it('leaves no staged records when the email already belongs to another staff account', async () => {
    const input = { ...intake(), contactEmail: `${randomUUID()}@example.com` }
    const staff = await payload.create({
      collection: 'clinicStaff',
      data: { email: input.contactEmail, status: 'pending' },
      overrideAccess: true,
    })
    try {
      expect((await call('stageClinicOnboarding', input)).error).toBeDefined()
      const [applications, clinics] = await Promise.all([
        payload.find({
          collection: 'clinicApplications',
          where: { clinicName: { equals: input.clinicName } },
          overrideAccess: true,
        }),
        payload.find({ collection: 'clinics', where: { name: { equals: input.clinicName } }, overrideAccess: true }),
      ])
      expect(applications.docs).toEqual([])
      expect(clinics.docs).toEqual([])
      expect(
        (await payload.findByID({ collection: 'clinicStaff', id: staff.id, overrideAccess: true })).clinic,
      ).toBeNull()
    } finally {
      await payload.delete({ collection: 'clinicStaff', id: staff.id, overrideAccess: true })
    }
  })

  it('preserves the first contact when a correction uses another staff account email', async () => {
    const input = intake()
    const { applicationId, clinicId, clinicStaffId } = stagedIds((await call('stageClinicOnboarding', input)).data)
    const otherEmail = `${randomUUID()}@example.com`
    const otherStaff = await payload.create({
      collection: 'clinicStaff',
      data: { email: otherEmail, status: 'pending' },
      overrideAccess: true,
    })
    try {
      const correction = await call('correctClinicOnboarding', {
        applicationId,
        contactEmail: otherEmail.toUpperCase(),
      })
      expect(correction.error).toBeDefined()
      expect((await call('readClinicOnboarding', { applicationId })).data).toMatchObject({
        contactEmail: input.contactEmail,
      })
      const [clinic, staff] = await Promise.all([
        payload.findByID({ collection: 'clinics', id: clinicId, depth: 0, overrideAccess: true }),
        payload.findByID({ collection: 'clinicStaff', id: clinicStaffId, depth: 0, overrideAccess: true }),
      ])
      expect(clinic.internalPrimaryContact?.email).toBe(input.contactEmail)
      expect(staff.email).toBe(input.contactEmail)
    } finally {
      await payload.delete({ collection: 'clinicStaff', id: otherStaff.id, overrideAccess: true })
    }
  })

  it('rejects incomplete input and keeps matching submissions from leaking record IDs', async () => {
    const input = intake()
    expect((await call('stageClinicOnboarding', { ...input, contactLastName: undefined })).error).toBeDefined()
    expect((await call('stageClinicOnboarding', { ...input, medicalSpecialtyIds: [] })).error).toBeDefined()
    expect(
      (
        await payload.find({
          collection: 'clinicApplications',
          where: { clinicName: { equals: input.clinicName } },
          overrideAccess: true,
        })
      ).docs,
    ).toEqual([])
    stagedIds((await call('stageClinicOnboarding', input)).data)
    const duplicate = await call('stageClinicOnboarding', { ...input, requestKey: randomUUID() })
    expect(duplicate.data).toBeUndefined()
    expect(duplicate.error).toMatchObject({ code: 'conflict' })
    expect(duplicate.error).not.toHaveProperty('applicationId')
  })
})
