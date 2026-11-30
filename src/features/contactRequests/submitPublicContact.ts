import 'server-only'

import config from '@payload-config'
import { APIError, getPayload } from 'payload'
import type { FormSubmission } from '@/payload-types'
import { FormSubmissionError } from '@/utilities/submitForm'
import { persistPublicContactSubmission } from './publicContactSubmissionHooks'

export async function submitPublicContact(submissionData: NonNullable<FormSubmission['submissionData']>) {
  const payload = await getPayload({ config })
  try {
    return await persistPublicContactSubmission(payload, submissionData)
  } catch (error) {
    if (error instanceof APIError && [400, 403, 503].includes(error.status)) {
      throw new FormSubmissionError('Public contact submission failed.', error.status)
    }
    throw error
  }
}
