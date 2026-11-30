import { createLocalReq, getPayload, type Payload } from 'payload'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import config from '@payload-config'
import { persistPublicContactSubmission } from '@/features/contactRequests/publicContactSubmissionHooks'
import type { DeliveryAdapter } from '@/features/transactionalEmail/delivery'
import { createTransactionalEmailWorker } from '@/features/transactionalEmail/worker'
import { buildRichText } from '../fixtures/richText'
import { cleanupTransactionalEmailFixtures } from '../fixtures/cleanupTransactionalEmailFixtures'

describe('public contact delivery', () => {
  let payload: Payload
  let observer: pg.Client
  let formId: number | undefined
  const submissionIds: number[] = []

  beforeAll(async () => {
    payload = await getPayload({ config })
    observer = new pg.Client({ connectionString: process.env.DATABASE_URI })
    await observer.connect()
    const form = await payload.create({
      collection: 'forms',
      data: {
        title: 'Synthetic contact test',
        slug: 'public-contact',
        generateSlug: false,
        confirmationType: 'message',
        confirmationMessage: buildRichText('Synthetic contact confirmation.'),
        fields: [
          { blockType: 'text', name: 'name' },
          { blockType: 'email', name: 'email' },
          { blockType: 'textarea', name: 'message' },
        ],
        emails: [],
      },
    })
    formId = form.id
  }, 60000)

  beforeEach(() => {
    vi.stubEnv('CI', 'false')
  })

  afterEach(() => vi.unstubAllEnvs())

  afterAll(async () => {
    try {
      await cleanupTransactionalEmailFixtures(
        payload,
        submissionIds.map((id) => `v1|contact-submission|${id}`),
      )
      for (const id of submissionIds) await payload.delete({ collection: 'form-submissions', id })
      if (formId) await payload.delete({ collection: 'forms', id: formId })
    } finally {
      await observer?.end()
    }
  })

  function fields(message: string) {
    return [
      { field: 'name', value: 'Test Visitor' },
      { field: 'email', value: 'visitor@example.test' },
      { field: 'message', value: message },
    ]
  }

  function submit(message: string) {
    return persistPublicContactSubmission(payload, fields(message))
  }

  it.each(['REST', 'GraphQL'] as const)(
    'does not allow the native %s path to bypass the contact entry point',
    async (payloadAPI) => {
      const before = await payload.count({ collection: 'form-submissions', where: { form: { equals: formId! } } })
      const req = await createLocalReq({ req: { payloadAPI } }, payload)
      const directSubmission = payload
        .create({
          collection: 'form-submissions',
          overrideAccess: false,
          req,
          data: { form: formId!, submissionData: fields('Synthetic public bypass regression') },
        })
        .then((doc) => {
          submissionIds.push(doc.id)
          return doc
        })
      await expect(directSubmission).rejects.toMatchObject({ status: 403 })
      expect(await payload.count({ collection: 'form-submissions', where: { form: { equals: formId! } } })).toEqual(
        before,
      )
    },
  )

  it('rolls back a form with an automatically generated public contact slug and builder emails', async () => {
    await payload.update({
      collection: 'forms',
      id: formId!,
      data: { slug: 'transactional-contact-test-fixture', generateSlug: false },
    })
    try {
      await expect(
        payload.create({
          collection: 'forms',
          data: {
            title: 'Public Contact',
            generateSlug: true,
            confirmationType: 'message',
            confirmationMessage: buildRichText('Synthetic contact confirmation.'),
            emails: [{ emailTo: 'legacy@example.test', subject: 'Synthetic legacy message' }],
          },
        }),
      ).rejects.toMatchObject({ status: 400 })
      const result = await payload.count({ collection: 'forms', where: { slug: { equals: 'public-contact' } } })
      expect(result.totalDocs).toBe(0)
    } finally {
      const candidate = await payload.find({
        collection: 'forms',
        where: { slug: { equals: 'public-contact' }, title: { equals: 'Public Contact' } },
        limit: 1,
      })
      if (candidate.docs[0]) await payload.delete({ collection: 'forms', id: candidate.docs[0].id })
      await payload.update({
        collection: 'forms',
        id: formId!,
        data: { slug: 'public-contact', generateSlug: false },
      })
    }
  })

  it('rejects pre-existing legacy email settings before the native builder can send', async () => {
    const formHooks = payload.collections.forms.config.hooks
    const afterChange = formHooks.afterChange
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue(null)
    try {
      // Reproduce a contact form saved before the guarded Forms hook was introduced.
      formHooks.afterChange = []
      await payload.update({
        collection: 'forms',
        id: formId!,
        data: {
          emails: [
            {
              emailTo: 'legacy@example.test',
              subject: 'Synthetic legacy message',
              message: buildRichText('Synthetic legacy body.'),
            },
          ],
        },
      })
      formHooks.afterChange = afterChange

      await expect(submit('Synthetic legacy contact message')).rejects.toMatchObject({ status: 503 })
      expect(send).not.toHaveBeenCalled()
    } finally {
      send.mockRestore()
      formHooks.afterChange = afterChange
      await payload.update({ collection: 'forms', id: formId!, data: { emails: [] } })
    }
  })

  it('keeps builder delivery suppressed when a scoped form changes before the legacy plugin reads it', async () => {
    const submissionHooks = payload.collections['form-submissions'].config.hooks
    const afterChange = submissionHooks.afterChange
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue(null)
    submissionHooks.afterChange = [
      async ({ doc, req }) => {
        await payload.update({
          collection: 'forms',
          id: formId!,
          req,
          data: {
            slug: 'transactional-contact-test-fixture',
            generateSlug: false,
            emails: [
              {
                emailTo: 'legacy@example.test',
                emailFrom: 'sender@example.test',
                subject: 'Synthetic legacy message',
                message: buildRichText('Synthetic legacy body.'),
              },
            ],
          },
        })
        return doc
      },
      ...(afterChange ?? []),
    ]
    try {
      const submission = await persistPublicContactSubmission(payload, [
        { field: 'email', value: 'compact@example.test' },
      ])
      expect(submission).toEqual({ id: expect.any(Number) })
      if (submission) submissionIds.push(submission.id)
      expect(send).not.toHaveBeenCalled()
    } finally {
      send.mockRestore()
      submissionHooks.afterChange = afterChange
      await payload.update({
        collection: 'forms',
        id: formId!,
        data: { slug: 'public-contact', generateSlug: false, emails: [] },
      })
    }
  })

  it('queues one operation for the persisted submission and delivers its full text once to the fixed test inbox', async () => {
    const message = 'Erste Zeile ✓\n\n<img src=x> | Zweite Zeile'
    const submission = (await submit(message))!
    submissionIds.push(submission.id)

    const { rows: operations } = await observer.query(
      'SELECT id, command_payload FROM transactional_email_outbox WHERE operation_reference = $1',
      [`v1|contact-submission|${submission.id}`],
    )
    expect(operations).toEqual([
      {
        id: expect.any(Number),
        command_payload: { type: 'contact.submission-received', submissionId: submission.id },
      },
    ])

    const delivery = {
      deliver: vi.fn<DeliveryAdapter['deliver']>(async () => ({
        type: 'accepted',
        messageId: 'fake-contact-message',
      })),
    }
    const req = await createLocalReq({}, payload)
    const worker = createTransactionalEmailWorker(req, { delivery, suppression: async () => 'cleared' as const })
    await worker.run(String(operations[0]!.id))
    await worker.run(String(operations[0]!.id))

    expect(delivery.deliver).toHaveBeenCalledOnce()
    const rendered = delivery.deliver.mock.calls[0]![0]
    expect(rendered).toMatchObject({
      recipientAddress: 'public-contact@example.test',
      text: expect.stringContaining(message),
      html: expect.stringContaining('&lt;img src=x&gt;'),
    })
    expect(JSON.stringify(rendered)).not.toContain('visitor@example.test')
  })

  it.each([' '.repeat(4), 'ä'.repeat(8500)])('rejects invalid message data without a submission', async (message) => {
    const before = await payload.count({ collection: 'form-submissions', where: { form: { equals: formId! } } })

    await expect(submit(message)).rejects.toMatchObject({ status: 400 })
    expect(await payload.count({ collection: 'form-submissions', where: { form: { equals: formId! } } })).toEqual(
      before,
    )
  })

  it('preserves email-only contact intake without claiming that it contains a message', async () => {
    const submission = (await persistPublicContactSubmission(payload, [
      { field: 'email', value: 'compact@example.test' },
    ]))!
    submissionIds.push(submission.id)

    const result = await observer.query('SELECT 1 FROM transactional_email_outbox WHERE operation_reference = $1', [
      `v1|contact-submission|${submission.id}`,
    ])
    expect(result.rowCount).toBe(0)
  })

  it('rolls back the form submission and email operation if accepting the email event fails', async () => {
    const eventHooks = payload.collections.transactionalEmailEvents.config.hooks
    const existing = eventHooks.beforeChange
    const counts = async () => ({
      submissions: await payload.count({ collection: 'form-submissions', where: { form: { equals: formId! } } }),
      contactOperations: (
        await observer.query(
          "SELECT count(*)::int AS count FROM transactional_email_outbox WHERE command_type = 'contact.submission-received'",
        )
      ).rows[0].count,
    })
    const before = await counts()
    eventHooks.beforeChange = [
      ...(existing ?? []),
      () => {
        throw new Error('Synthetic email event storage failure')
      },
    ]
    try {
      await expect(submit('A synthetic message to roll back')).rejects.toThrow()
      expect(await counts()).toEqual(before)
    } finally {
      eventHooks.beforeChange = existing
    }
  })
})
