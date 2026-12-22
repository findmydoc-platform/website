import { z } from 'zod'
const id = z
  .string()
  .regex(/^[1-9]\d*$/u)
  .refine((value) => Number.isSafeInteger(Number(value)))
  .transform(Number)
export const pairChangeInput = z.strictObject({
  change: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('deactivateDoctor'), doctorId: id }),
    z.strictObject({
      kind: z.literal('deactivateOffer'),
      offeringId: id,
      expectedRevision: z.string().datetime({ offset: true }),
    }),
    z.strictObject({ kind: z.literal('unlink'), assignmentId: id, doctorId: id, offeringId: id }),
  ]),
  confirmation: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
})
export type PairChangeInput = z.infer<typeof pairChangeInput>
