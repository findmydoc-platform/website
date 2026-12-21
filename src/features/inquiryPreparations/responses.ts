import { z } from 'zod'
import { inquiryIdSchema } from '@/features/inquiryAggregate/contracts'

const timestamp = z.iso.datetime({ offset: true })

const inquirySelectionFieldSchema = z.enum(['doctor', 'treatment', 'pair'])
export type InquirySelectionField = z.infer<typeof inquirySelectionFieldSchema>

export const preparationReceiptSchema = z
  .object({
    reference: z.uuid(),
    authorizedAt: timestamp,
    expiresAt: timestamp,
    status: z.enum([
      'saved-not-sent',
      'sign-in-required',
      'try-again',
      'outcome-unknown',
      'submitted',
      'selection-invalid',
    ]),
    field: inquirySelectionFieldSchema.optional(),
    clinicName: z.string().optional(),
    inquiryId: inquiryIdSchema.optional(),
    firstAttemptAt: timestamp.optional(),
    attemptKey: z.uuid().optional(),
  })
  .refine((receipt) => (receipt.status === 'selection-invalid') === (receipt.field !== undefined))
  .refine((receipt) => (receipt.status === 'submitted') === (receipt.inquiryId !== undefined))
  .refine((receipt) => receipt.status !== 'try-again' || Boolean(receipt.firstAttemptAt && receipt.attemptKey))
  .refine((receipt) => receipt.status !== 'saved-not-sent' || (!receipt.firstAttemptAt && !receipt.attemptKey))

export type PreparationReceipt = z.infer<typeof preparationReceiptSchema>

export const PREPARATION_PAGE_SIZE = 25

export const preparationPageSchema = z.object({
  preparations: z.array(preparationReceiptSchema).max(PREPARATION_PAGE_SIZE),
  nextCursor: z.int().positive().nullable(),
})
