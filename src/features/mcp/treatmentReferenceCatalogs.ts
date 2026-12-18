import { z } from 'zod'
import type { Where } from 'payload'
import { defineTaskAction } from './taskTools'
import { referenceSearchFields, type ReferenceCatalogs } from './referenceData'

export const treatmentReferenceCatalogs = {
  treatments: {
    label: 'Find Treatments',
    description: 'Find existing Treatments by ID or name.',
    action: defineTaskAction(
      ['referenceData.treatments'],
      z.strictObject(referenceSearchFields).describe('Find a centrally defined Treatment to select by ID.'),
      async (req, { id, query, limit = 20, page = 1 }) => {
        const filters: Where[] = []
        if (id !== undefined) filters.push({ id: { equals: id } })
        if (query !== undefined) filters.push({ name: { contains: query } })
        const found = await req.payload.find({
          collection: 'treatments',
          depth: 0,
          limit,
          page,
          overrideAccess: false,
          req,
          select: { name: true },
          sort: ['name', 'id'],
          ...(filters.length ? { where: { and: filters } } : {}),
        })
        return {
          catalog: 'treatments',
          items: found.docs.map(({ id, name }) => ({ id, label: name })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
} satisfies ReferenceCatalogs
