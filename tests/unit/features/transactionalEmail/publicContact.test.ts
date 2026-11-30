import type { PayloadRequest } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPublicContactCatalogEntry } from '@/features/transactionalEmail/publicContact'

const command = { type: 'contact.submission-received', submissionId: 43 } as const

function storedSubmission(slug = 'public-contact') {
  const message = '  Anfang ✓\r\n\r\n<em>synthetic content</em>  '
  const loadMessage = vi.fn(() => ({ submissionData: [{ field: 'message', value: message }] }))
  const findByID = async ({ collection, select }: { collection: string; select: Record<string, boolean> }) => {
    if (collection === 'forms') return { slug, emails: [] }
    return select.submissionData ? loadMessage() : { form: 42 }
  }
  return { message, loadMessage, req: { payload: { findByID } } as unknown as PayloadRequest }
}

afterEach(() => vi.unstubAllEnvs())

describe('public contact email source', () => {
  it('binds production to the business inbox and loads the full message only for rendering', async () => {
    vi.stubEnv('PUBLIC_CONTACT_PREVIEW_RECIPIENT', 'ignored@example.test')
    const { message, loadMessage, req } = storedSubmission()
    const entry = createPublicContactCatalogEntry(req, 'production')
    const recipient = await entry.authorizeAndResolve(command, null)

    expect(recipient.address).toBe('info@findmydoc.eu')
    expect(loadMessage).not.toHaveBeenCalled()
    const prepared = await entry.revalidate(command)
    expect(prepared.status).toBe('eligible')
    if (prepared.status !== 'eligible') throw new Error('Expected eligible public contact email')
    expect(loadMessage).not.toHaveBeenCalled()

    const rendered = await prepared.prepare()
    expect(rendered.subject).not.toContain('synthetic content')
    expect(rendered.html).toContain('&lt;em&gt;')
    expect(rendered.html).not.toContain('<em>synthetic content</em>')
    expect(rendered.text).toContain(`\n\n${message}`)
    expect(rendered.text.endsWith(message)).toBe(true)
  })

  it.each([undefined, 'info@findmydoc.eu'])(
    'fails closed in Preview without an independent valid recipient',
    async (mailbox) => {
      vi.stubEnv('PUBLIC_CONTACT_PREVIEW_RECIPIENT', mailbox)
      const { req } = storedSubmission()
      await expect(
        createPublicContactCatalogEntry(req, 'preview').authorizeAndResolve(command, null),
      ).rejects.toMatchObject({
        code: 'environment-unavailable',
      })
    },
  )

  it('binds Preview to its configured test recipient', async () => {
    vi.stubEnv('PUBLIC_CONTACT_PREVIEW_RECIPIENT', 'preview-only@example.test')
    const { req } = storedSubmission()
    await expect(
      createPublicContactCatalogEntry(req, 'preview').authorizeAndResolve(command, null),
    ).resolves.toMatchObject({ address: 'preview-only@example.test' })
  })

  it('does not prepare submissions from a different persisted form', async () => {
    const { req, loadMessage } = storedSubmission('other-form')
    const entry = createPublicContactCatalogEntry(req, 'test')
    await expect(entry.authorizeAndResolve(command, null)).rejects.toMatchObject({ code: 'source-missing' })
    await expect(entry.revalidate(command)).resolves.toMatchObject({ status: 'suppressed', outcomeCode: 'ineligible' })
    expect(loadMessage).not.toHaveBeenCalled()
  })
})
