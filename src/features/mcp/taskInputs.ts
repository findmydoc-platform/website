import { z } from 'zod'

export const taskId = z.number().int().positive().safe()
export const taskRevision = z.iso.datetime({ offset: true })
export const taskPagination = {
  page: z.number().int().min(1).max(10_000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
}
