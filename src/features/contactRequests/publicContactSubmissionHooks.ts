import type { BeforeEmail } from '@payloadcms/plugin-form-builder/types'
import {
  APIError,
  createLocalReq,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type Payload,
  type PayloadRequest,
} from 'payload'
import type { TransactionalEmailCommands } from '@/features/transactionalEmail'
import { selectTransactionalEmailCommandAcceptance } from '@/features/transactionalEmail/payloadIntegration'
import type { Form, FormSubmission } from '@/payload-types'
import { contactMessageField, publicContactSlug, readPublicContactSubmission } from './publicContactSubmission'

const command = 'contact.submission-received' as const

type ContactBridgeScope = {
  formId: number
  commands?: TransactionalEmailCommands
}

const contactBridgeScopes = new WeakMap<PayloadRequest, ContactBridgeScope>()

export async function persistPublicContactSubmission(
  payload: Payload,
  submissionData: NonNullable<FormSubmission['submissionData']>,
) {
  const req = await createLocalReq({}, payload)
  const { docs } = await payload.find({
    collection: 'forms',
    where: { slug: { equals: publicContactSlug } },
    limit: 1,
    depth: 0,
    overrideAccess: false,
    req,
    select: {},
  })
  const form = docs[0]
  if (!form) return null

  contactBridgeScopes.set(req, { formId: form.id })
  try {
    const submission = await payload.create({
      collection: 'form-submissions',
      data: { form: form.id, submissionData },
      depth: 0,
      overrideAccess: false,
      req,
      select: { submissionData: true },
    })
    return { id: submission.id }
  } finally {
    contactBridgeScopes.delete(req)
  }
}

export const omitLegacyContactEmails: BeforeEmail<FormSubmission> = (emails, { req }) =>
  contactBridgeScopes.has(req) ? [] : emails

// The form builder's field hook generates the slug after collection beforeChange hooks.
export const preventPublicContactLegacyEmail: CollectionAfterChangeHook<Form> = ({ doc }) => {
  if (doc.slug === publicContactSlug && doc.emails?.length) {
    throw new APIError('Remove the form builder email settings for the public contact form.', 400)
  }
  return doc
}

export const validatePublicContactSubmission: CollectionBeforeChangeHook<FormSubmission> = async ({
  data,
  operation,
  req,
}) => {
  if (operation !== 'create') return data
  if (!data.form) return data
  const id = typeof data.form === 'object' ? data.form.id : data.form
  const form = await req.payload.findByID({
    collection: 'forms',
    id,
    req,
    overrideAccess: true,
    depth: 0,
    disableErrors: true,
    select: { slug: true, emails: true },
  })
  const scope = contactBridgeScopes.get(req)
  if (form?.slug !== publicContactSlug) {
    if (scope) throw new APIError('Contact form service is unavailable.', 503)
    return data
  }
  if (!scope || scope.formId !== id) throw new APIError('Use the public contact endpoint.', 403)
  if (form.emails?.length) throw new APIError('Contact form service is unavailable.', 503)

  const submission = readPublicContactSubmission(data.submissionData)
  if (!submission) throw new APIError('Invalid public contact submission.', 400)
  if (submission.message === null) return data

  const acceptance = selectTransactionalEmailCommandAcceptance(command)
  if (acceptance.kind === 'active') {
    if ((await req.transactionID) == null) throw new APIError('Contact form service is unavailable.', 503)
    scope.commands = acceptance.bind(req)
  }
  return data
}

export const queuePublicContactNotification: CollectionAfterChangeHook<FormSubmission> = async ({ doc, req }) => {
  const commands = contactBridgeScopes.get(req)?.commands
  if (!commands) return doc
  if (!contactMessageField(doc.submissionData)) throw new APIError('Contact form service is unavailable.', 503)
  await commands.accept({ type: command, submissionId: doc.id })
  return doc
}
