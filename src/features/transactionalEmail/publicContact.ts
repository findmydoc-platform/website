import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { contactMessageField, publicContactSlug } from '@/features/contactRequests/publicContactSubmission'
import type { CatalogEntry, EligibleCatalogPreparation } from './catalog'
import type { TransactionalEmailCommand } from './commands'
import type { EmailEnvironment } from './environment'
import { TransactionalEmailError } from './errors'
import { renderPublicContactSubmission } from './preparation'

type Command = Extract<TransactionalEmailCommand, { type: 'contact.submission-received' }>

const productionMailbox = 'info@findmydoc.eu'
const syntheticMailbox = 'public-contact@example.test'
const mailboxSchema = z.email().max(254)

function resolveContactMailbox(environment: EmailEnvironment): string {
  if (environment === 'production') return productionMailbox
  if (environment !== 'preview') return syntheticMailbox

  const address = mailboxSchema.safeParse(process.env.PUBLIC_CONTACT_PREVIEW_RECIPIENT?.trim().toLowerCase())
  if (!address.success || address.data === productionMailbox) {
    throw new TransactionalEmailError('environment-unavailable')
  }
  return address.data
}

export function createPublicContactCatalogEntry(
  req: PayloadRequest,
  environment: EmailEnvironment,
): CatalogEntry<Command> {
  async function getSubmission(id: number) {
    return req.payload.findByID({
      collection: 'form-submissions',
      id,
      req,
      overrideAccess: true,
      depth: 0,
      disableErrors: true,
      select: { form: true },
    })
  }

  async function loadRecipient(id: number) {
    const submission = await getSubmission(id)
    if (!submission) return { status: 'missing' as const }

    const formId = typeof submission.form === 'number' ? submission.form : submission.form.id
    const form = await req.payload.findByID({
      collection: 'forms',
      id: formId,
      req,
      overrideAccess: true,
      depth: 0,
      disableErrors: true,
      select: { slug: true, emails: true },
    })
    if (form?.slug !== publicContactSlug || form.emails?.length) return { status: 'ineligible' as const }

    return {
      status: 'eligible' as const,
      recipient: { address: resolveContactMailbox(environment), binding: JSON.stringify([id, formId]) },
    }
  }

  return {
    isRecipientAllowed: (recipient) => recipient.address === resolveContactMailbox(environment),
    async authorizeAndResolve(command) {
      const source = await loadRecipient(command.submissionId)
      if (source.status !== 'eligible') throw new TransactionalEmailError('source-missing')
      return source.recipient
    },
    async revalidate(command) {
      const source = await loadRecipient(command.submissionId)
      if (source.status === 'missing') return { status: 'suppressed', outcomeCode: 'source-unavailable' }
      if (source.status === 'ineligible') return { status: 'suppressed', outcomeCode: 'ineligible' }
      const preparation: EligibleCatalogPreparation = {
        status: 'eligible',
        recipient: source.recipient,
        async prepare() {
          const submission = await req.payload.findByID({
            collection: 'form-submissions',
            id: command.submissionId,
            req,
            overrideAccess: true,
            depth: 0,
            disableErrors: true,
            select: { submissionData: true },
          })
          const message = contactMessageField(submission?.submissionData)
          if (!message) throw new TransactionalEmailError('source-missing')
          return renderPublicContactSubmission(source.recipient.address, message)
        },
      }
      return preparation
    },
  }
}
