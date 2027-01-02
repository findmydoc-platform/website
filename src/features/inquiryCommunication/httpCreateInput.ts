import { z } from 'zod'

import { inquiryIdSchema, verifiedInquiryCreateInputSchema } from './contracts'

const discardLegacySession = (body: unknown): unknown => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return body
  return Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'session_id'))
}

export const verifiedInquiryCreateRequestSchema = z.preprocess(
  discardLegacySession,
  verifiedInquiryCreateInputSchema.safeExtend({ expectedPatientId: inquiryIdSchema.optional() }),
)
