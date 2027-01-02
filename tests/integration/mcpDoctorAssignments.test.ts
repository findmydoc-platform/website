import { randomUUID } from 'node:crypto'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { buildRichText } from '../fixtures/richText'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP doctor assignments', () => {
  let payload: Payload
  let clinicId: number
  let otherClinicId: number
  let doctorId: number
  let otherDoctorId: number
  let specialtyId: number
  let specialtyAssignmentId: number
  const specialtyName = 'MCP doctor specialty ' + randomUUID()
  const workflowToken = randomUUID()
  const removeSpecialtyToken = randomUUID()
  const removeTreatmentToken = randomUUID()
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const clinicIds: number[] = []
  const doctorIds: number[] = []
  const specialtyIds: number[] = []
  const specialtyAssignmentIds: number[] = []
  const treatmentIds: number[] = []
  const treatmentAssignmentIds: number[] = []

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-doctor-assignments',
      createdStaffIds: staffIds,
    })
    for (const [apiKey, doctorAssignments] of [
      [workflowToken, { read: true, manageSpecialty: true, manageTreatment: true }],
      [removeSpecialtyToken, { removeSpecialty: true }],
      [removeTreatmentToken, { removeTreatment: true }],
    ] as const) {
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        data: {
          user: staff.id,
          enableAPIKey: true,
          apiKey,
          doctorAssignments,
          ...(apiKey === workflowToken ? { referenceData: { specialties: true, treatments: true } } : {}),
        },
      })
      keyIds.push(key.id)
    }
    const clinic = await payload.create({
      collection: 'clinics',
      data: { name: 'MCP assignment clinic', slug: randomUUID() },
    })
    clinicId = clinic.id
    clinicIds.push(clinicId)
    const otherClinic = await payload.create({
      collection: 'clinics',
      data: { name: 'Other MCP assignment clinic', slug: randomUUID() },
    })
    otherClinicId = otherClinic.id
    clinicIds.push(otherClinicId)
    const doctor = await payload.create({
      collection: 'doctors',
      data: {
        clinic: clinicId,
        firstName: 'Ada',
        lastName: 'Example',
        fullName: 'Ada Example',
        slug: randomUUID(),
        gender: 'female',
        qualifications: ['Example qualification'],
        languages: ['english'],
        active: false,
      },
    })
    doctorId = doctor.id
    doctorIds.push(doctorId)
    const otherDoctor = await payload.create({
      collection: 'doctors',
      data: {
        clinic: clinicId,
        firstName: 'Grace',
        lastName: 'Example',
        fullName: 'Grace Example',
        slug: randomUUID(),
        gender: 'female',
        qualifications: ['Example qualification'],
        languages: ['english'],
        active: false,
      },
    })
    otherDoctorId = otherDoctor.id
    doctorIds.push(otherDoctorId)
    const specialty = await payload.create({
      collection: 'medical-specialties',
      data: { name: specialtyName, iconKey: 'fallback' },
    })
    specialtyId = specialty.id
    specialtyIds.push(specialtyId)
    const assignment = await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctorId,
        medicalSpecialty: specialtyId,
        specializationLevel: 'advanced',
        certifications: [{ certification: 'Example board certification' }],
      },
    })
    specialtyAssignmentId = assignment.id
    specialtyAssignmentIds.push(specialtyAssignmentId)
  }, 30_000)

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'doctorspecialties', ids: specialtyAssignmentIds },
      { collection: 'doctortreatments', ids: treatmentAssignmentIds },
      { collection: 'doctors', ids: doctorIds },
      { collection: 'clinics', ids: clinicIds },
      { collection: 'treatments', ids: treatmentIds },
      { collection: 'medical-specialties', ids: specialtyIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
  })

  function call(name: string, args: Record<string, unknown>, token = workflowToken) {
    return sendMcpRequest(payload, token, { method: 'tools/call', params: { name, arguments: args } })
  }

  it('finds an existing specialty and reads its assignment only within the selected clinic and doctor', async () => {
    const tools = (await sendMcpRequest(payload, workflowToken, { method: 'tools/list' })).result?.tools
    expect(
      tools?.find(({ name }) => name === 'readClinicDoctors')?.inputSchema.properties?.action?.enum ?? [],
    ).toContain('readSpecialtyAssignments')
    expect(await call('searchReferenceData', { action: 'specialties', id: specialtyId })).toMatchObject({
      result: { structuredContent: { catalog: 'specialties', items: [{ id: specialtyId, label: specialtyName }] } },
    })
    const selection = { action: 'readSpecialtyAssignments', clinicId, doctorId, specialtyId }
    expect(await call('readClinicDoctors', selection)).toMatchObject({
      result: {
        structuredContent: {
          clinicId,
          doctorId,
          fullName: 'Ada Example',
          assignments: [
            {
              assignmentId: specialtyAssignmentId,
              specialtyId,
              label: specialtyName,
              specializationLevel: 'advanced',
              certifications: ['Example board certification'],
              revision: expect.stringMatching(/^[0-9a-f]{64}$/),
            },
          ],
        },
      },
    })
    expect(await call('readClinicDoctors', { ...selection, clinicId: otherClinicId })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
  })

  it('creates exactly one specialty assignment from an unassigned reference preview', async () => {
    const name = 'MCP second specialty ' + randomUUID()
    const { id } = await payload.create({ collection: 'medical-specialties', data: { name, iconKey: 'fallback' } })
    specialtyIds.push(id)
    const target = { clinicId, doctorId, specialtyId: id }
    const { result } = await call('readClinicDoctors', { ...target, action: 'readSpecialtyAssignments' })
    expect(result?.structuredContent).toMatchObject({
      clinicId,
      doctorId,
      assignments: [],
      selectedReference: { specialtyId: id, label: name, unassignedRevision: expect.stringMatching(/^[0-9a-f]{64}$/) },
    })
    const { selectedReference } = result?.structuredContent as { selectedReference: { unassignedRevision: string } }
    const change = {
      ...target,
      action: 'addSpecialtyAssignment',
      expectedRevision: selectedReference.unassignedRevision,
      specializationLevel: 'specialist',
    }
    const attempts = await Promise.all([call('manageDoctorProfile', change), call('manageDoctorProfile', change)])
    const created = attempts.filter(({ result }) => result?.isError !== true)
    const assignmentId = created[0]?.result?.structuredContent?.assignmentId
    if (typeof assignmentId === 'number') specialtyAssignmentIds.push(assignmentId)
    expect(created, JSON.stringify(attempts.map(({ result }) => result?.structuredContent))).toHaveLength(1)
    expect(created[0]?.result?.structuredContent).toMatchObject({
      ...target,
      assignmentId: expect.any(Number),
      label: name,
      specializationLevel: 'specialist',
      certifications: [],
    })
    expect(attempts.find(({ result }) => result?.isError)?.result?.structuredContent).toMatchObject({
      code: 'conflict',
    })
    expect(await call('readClinicDoctors', { ...target, action: 'readSpecialtyAssignments' })).toMatchObject({
      result: {
        structuredContent: { assignments: [{ assignmentId }], selectedReference: { unassignedRevision: null } },
      },
    })
  })

  it('rejects stale changes and removals and requires a separate specialty removal grant', async () => {
    const selection = { clinicId, doctorId, specialtyId, action: 'readSpecialtyAssignments' }
    const before = (await call('readClinicDoctors', selection)).result?.structuredContent as {
      assignments: [{ revision: string }]
    }
    const { revision } = before.assignments[0]
    const target = { clinicId, doctorId, assignmentId: specialtyAssignmentId }
    const change = {
      ...target,
      action: 'updateSpecialtyAssignment',
      expectedRevision: revision,
      specializationLevel: 'expert',
    }
    const { result: updated } = await call('manageDoctorProfile', change)
    expect(updated?.structuredContent).toMatchObject({
      ...target,
      specialtyId,
      specializationLevel: 'expert',
      certifications: ['Example board certification'],
    })
    const freshRevision = updated?.structuredContent?.revision
    expect(freshRevision).not.toEqual(revision)
    expect(await call('manageDoctorProfile', { ...change, certifications: [] })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    const tools = (await sendMcpRequest(payload, removeSpecialtyToken, { method: 'tools/list' })).result?.tools
    expect(tools?.map(({ name }) => name)).toEqual(['removeDoctorAssignment'])
    expect(tools?.[0]?.inputSchema?.properties?.action?.enum).toEqual(['removeSpecialty'])
    const removal = { ...target, action: 'removeSpecialty', expectedRevision: freshRevision }
    expect(await call('removeDoctorAssignment', removal)).toMatchObject({
      result: { isError: true, content: [{ text: expect.stringContaining('not found') }] },
    })
    expect(
      await call('removeDoctorAssignment', { ...removal, expectedRevision: revision }, removeSpecialtyToken),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'conflict' } } })
    expect(
      await call('removeDoctorAssignment', { ...removal, clinicId: otherClinicId }, removeSpecialtyToken),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    expect(await call('readClinicDoctors', selection)).toMatchObject({
      result: {
        structuredContent: {
          assignments: [
            { assignmentId: specialtyAssignmentId, revision: freshRevision, specializationLevel: 'expert' },
          ],
        },
      },
    })
    expect(await call('removeDoctorAssignment', removal, removeSpecialtyToken)).toMatchObject({
      result: { structuredContent: { ...target, specialtyId, removed: true } },
    })
    expect(await call('readClinicDoctors', selection)).toMatchObject({
      result: { structuredContent: { assignments: [] } },
    })
    expect(await call('searchReferenceData', { action: 'specialties', id: specialtyId })).toMatchObject({
      result: { structuredContent: { items: [{ id: specialtyId, label: specialtyName }] } },
    })
  })

  it('manages a scoped Treatment assignment with its own removal grant and preserves the catalog record', async () => {
    const treatmentName = 'MCP catalog Treatment ' + randomUUID()
    const { id: treatmentId } = await payload.create({
      collection: 'treatments',
      data: { name: treatmentName, description: buildRichText('Catalog description'), medicalSpecialty: specialtyId },
    })
    treatmentIds.push(treatmentId)
    await payload.create({
      collection: 'clinictreatments',
      data: { clinic: clinicId, treatment: treatmentId, active: false, price: 100 },
    })
    const reference = { action: 'treatments', id: treatmentId }
    const catalogResult = { result: { structuredContent: { items: [{ id: treatmentId, label: treatmentName }] } } }
    expect(await call('searchReferenceData', reference)).toMatchObject(catalogResult)

    const target = { clinicId, doctorId }
    const selected = { ...target, treatmentId, action: 'readTreatmentAssignments' }
    const preview = (await call('readClinicDoctors', selected)).result?.structuredContent
    expect(preview).toMatchObject({
      ...target,
      assignments: [],
      selectedReference: {
        treatmentId,
        label: treatmentName,
        unassignedRevision: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    })
    const { selectedReference } = preview as { selectedReference: { unassignedRevision: string } }
    const { result: added } = await call('manageDoctorProfile', {
      ...target,
      action: 'addTreatmentAssignment',
      treatmentId,
      specializationLevel: 'general_practice',
      expectedRevision: selectedReference.unassignedRevision,
    })
    const assignmentId = added?.structuredContent?.assignmentId
    if (typeof assignmentId === 'number') treatmentAssignmentIds.push(assignmentId)
    expect(added?.structuredContent).toMatchObject({
      ...target,
      assignmentId: expect.any(Number),
      treatmentId,
      label: treatmentName,
      specializationLevel: 'general_practice',
      treatmentsPerformed: null,
    })

    const change = {
      ...target,
      assignmentId,
      expectedRevision: added?.structuredContent?.revision,
      action: 'updateTreatmentAssignment',
      specializationLevel: 'sub_specialist',
    }
    expect(await call('manageDoctorProfile', { ...change, treatmentsPerformed: 42 })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    expect(await call('manageDoctorProfile', { ...change, doctorId: otherDoctorId })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    const { result: edited } = await call('manageDoctorProfile', change)
    const revision = edited?.structuredContent?.revision
    expect(await call('readClinicDoctors', selected)).toMatchObject({
      result: {
        structuredContent: {
          assignments: [
            { assignmentId, treatmentId, revision, specializationLevel: 'sub_specialist', treatmentsPerformed: null },
          ],
        },
      },
    })

    const removal = { ...target, assignmentId, action: 'removeTreatment', expectedRevision: revision }
    expect(await call('removeDoctorAssignment', removal, removeSpecialtyToken)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })
    expect(
      await call(
        'removeDoctorAssignment',
        { ...removal, expectedRevision: change.expectedRevision },
        removeTreatmentToken,
      ),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'conflict' } } })
    expect(await call('removeDoctorAssignment', removal, removeTreatmentToken)).toMatchObject({
      result: { structuredContent: { ...target, assignmentId, treatmentId, removed: true } },
    })
    expect(await call('readClinicDoctors', selected)).toMatchObject({
      result: { structuredContent: { assignments: [] } },
    })
    expect(await call('searchReferenceData', reference)).toMatchObject(catalogResult)
  })
})
