import { randomUUID } from 'node:crypto'
import { ensureBaseline } from '../tests/fixtures/ensureBaseline'
import { buildRichText } from '../tests/fixtures/richText'
import { asClinicScopedPayloadUser, createClinicTestUser } from '../tests/fixtures/testUsers'
import { createInquiryModerationReport, decideInquiryModerationCase } from '../src/features/inquiryModeration/service'
import { readClinicInquiryDetail, sendClinicInquiryMessage } from '../src/features/inquiryCommunication/service'
import { createLocalReq, getPayload } from 'payload'
import config from '../src/payload.config'
import { createClinicReviewBrowserFixture } from '../tests/fixtures/createClinicReviewBrowserFixture'
import { createClinicPair } from '../tests/fixtures/clinicPair'
import { createPublicClinicFixture } from '../tests/fixtures/createPublicClinicFixture'
import { createTransactionalEmailWorker } from '../src/features/transactionalEmail/worker'

const payload = await getPayload({ config })
try {
  const [command, id] = process.argv.slice(2)
  let result: unknown
  if (command === 'baseline' || command === 'verify-db') {
    if (command === 'baseline') await ensureBaseline(payload)
    await payload.count({ collection: 'pages' })
    result = { completed: true }
  } else if (command === 'create') {
    const city = (await payload.find({ collection: 'cities', limit: 1, overrideAccess: true })).docs[0]!
    const fixture = await createPublicClinicFixture(payload, city.id, {
      slugPrefix: `preparation-browser${id ? `-${id}` : ''}-${randomUUID().slice(0, 8)}`,
    })
    result = {
      id: fixture.clinic.id,
      slug: fixture.clinic.slug,
      name: fixture.clinic.name,
      doctorId: fixture.doctor.id,
    }
  } else if (command === 'treatment' && id) {
    const clinicId = Number(id)
    const clinic = await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0 })
    if (process.env.NODE_ENV !== 'test' || !clinic.slug?.startsWith('preparation-browser-'))
      throw new Error('Expected an isolated browser clinic fixture.')
    const { docs } = await payload.find({
      collection: 'doctors',
      where: { clinic: { equals: clinicId } },
      depth: 0,
      limit: 2,
    })
    if (docs.length !== 1 || !docs[0]) throw new Error('Expected one doctor for the inquiry fixture.')
    const specialty = (await payload.find({ collection: 'medical-specialties', depth: 0, limit: 1 })).docs[0]
    if (!specialty) throw new Error('Expected a synthetic fixture specialty.')
    const labels = { de: 'Synthetische Behandlung B289', en: 'Synthetic treatment E734' }
    const treatment = await payload.create({
      collection: 'treatments',
      locale: 'de',
      data: {
        name: `Synthetic fixture treatment ${randomUUID()}`,
        displayName: labels.de,
        description: buildRichText('Synthetic treatment description'),
        medicalSpecialty: specialty.id,
      },
    })
    await payload.update({ collection: 'treatments', id: treatment.id, locale: 'en', data: { displayName: labels.en } })
    await createClinicPair(payload, {
      clinicId,
      doctorId: docs[0].id,
      treatmentId: treatment.id,
      price: 120,
      active: 'offer',
    })
    result = { id: treatment.id, labels }
  } else if (command === 'clinic-message' && id) {
    if (process.env.NODE_ENV !== 'test') throw new Error('Expected the browser test environment.')
    const inquiry = await payload.findByID({ collection: 'patientClinicInquiries', id, depth: 0 })
    if (typeof inquiry.clinic !== 'number') throw new Error('Expected a synthetic inquiry clinic.')
    const clinic = await payload.findByID({ collection: 'clinics', id: inquiry.clinic, depth: 0 })
    if (!clinic.slug?.startsWith('preparation-browser-'))
      throw new Error('Expected an isolated browser clinic fixture.')
    const staff = await createClinicTestUser(payload, { emailPrefix: `browser-message-${id}` })
    const req = await createLocalReq({ user: await asClinicScopedPayloadUser(payload, staff, inquiry.clinic) }, payload)
    const detail = await readClinicInquiryDetail(req, { inquiryId: id })
    const text = `Synthetic clinic message for inquiry ${id}.`
    const sent = await sendClinicInquiryMessage(req, {
      expectedRevision: detail.inquiry.revision,
      idempotencyKey: `browser-message-${id}`,
      inquiryId: id,
      text,
    })
    const message = sent.inquiry.timeline.find((item) => item.kind === 'external-message' && item.text === text)
    if (!message) throw new Error('Expected the synthetic clinic message.')
    result = { id: message.id, text }
  } else if (command === 'restrict' && id) {
    const inquiry = await payload.findByID({ collection: 'patientClinicInquiries', id, depth: 0 })
    if (typeof inquiry.clinic !== 'number' || typeof inquiry.patient !== 'number')
      throw new Error('Expected synthetic inquiry participants.')
    const clinicStaff = await createClinicTestUser(payload, { emailPrefix: `browser-restriction-${id}` })
    const clinicReq = await createLocalReq(
      { user: await asClinicScopedPayloadUser(payload, clinicStaff, inquiry.clinic) },
      payload,
    )
    const moderator = await payload.create({
      collection: 'platformStaff',
      data: {
        email: `browser-moderation-${id}@example.test`,
        firstName: 'Fixture',
        lastName: 'Moderator',
        role: 'support',
        capabilities: ['conversation-moderation'],
        supabaseUserId: `browser-moderator-${id}`,
      },
      context: { trustedPlatformStaffOps: true, disableRevalidate: true },
    })
    const moderatorReq = await createLocalReq({ user: { ...moderator, collection: 'platformStaff' } }, payload)
    const detail = await readClinicInquiryDetail(clinicReq, { inquiryId: id })
    const binding = detail.inquiry.binding
    if (!('conversationId' in binding)) throw new Error('Expected a synthetic conversation binding.')
    const report = await createInquiryModerationReport(clinicReq, {
      inquiryId: id,
      targetId: binding.conversationId,
      targetType: 'conversation',
      category: 'privacy-concern',
      idempotencyKey: `browser-restriction-${id}`,
    })
    await decideInquiryModerationCase(moderatorReq, {
      caseId: report.reportId,
      category: 'privacy-concern',
      outcome: 'conversation-restricted',
      affectedActor: { kind: 'patient', id: String(inquiry.patient) },
      reason: 'Synthetic restriction for browser verification',
    })
    result = { caseId: report.reportId }
  } else if (command === 'platform' && id) {
    const email = `cms-publication-fixture-${id}@findmydoc.eu`
    await payload.create({
      collection: 'platformStaff',
      data: { email, firstName: 'CMS', lastName: 'Editor', role: 'support', supabaseUserId: id },
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true, disableRevalidate: true },
    })
    result = { email }
  } else if (command === 'review-profile') {
    result = await createClinicReviewBrowserFixture(payload)
  } else if (command === 'worker') {
    const worker = createTransactionalEmailWorker(await createLocalReq({}, payload))
    for (const candidate of await worker.candidatesForBatch(0)) await worker.run(String(candidate))
    result = { completed: true }
  } else if ((command === 'approved' || command === 'pending') && id) {
    await payload.update({ collection: 'clinics', id: Number(id), data: { status: command }, overrideAccess: true })
    result = { completed: true }
  } else if ((command === 'trash-clinic' || command === 'restore-clinic') && id) {
    const clinic = await payload.findByID({ collection: 'clinics', id, overrideAccess: true, trash: true })
    if (process.env.NODE_ENV !== 'test' || !clinic.slug?.startsWith('preparation-browser')) {
      throw new Error('Expected an isolated browser clinic fixture.')
    }
    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { deletedAt: command === 'trash-clinic' ? new Date().toISOString() : null },
      overrideAccess: true,
      trash: true,
    })
    result = { completed: true }
  } else if (command === 'count' && id) {
    result = await payload.count({
      collection: 'patientClinicInquiries',
      where: { clinic: { equals: Number(id) } },
      overrideAccess: true,
    })
  } else throw new Error('Unknown isolated browser fixture command.')
  console.log(JSON.stringify(result))
} finally {
  await payload.destroy()
}

process.exit(0)
