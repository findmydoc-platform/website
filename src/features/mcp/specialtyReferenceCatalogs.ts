import { z } from 'zod'
import type { Where } from 'payload'
import { buildMedicalSpecialtyParentFilter } from '@/collections/MedicalSpecialties/parentEligibility'
import { referenceSearchFields, type ReferenceCatalogs } from './referenceData'
import { defineTaskAction } from './taskTools'

export const specialtyReferenceCatalogs = {
  specialties: {
    label: 'Find medical specialties',
    description: 'Find medical specialty IDs for clinic applications and doctor assignments.',
    action: defineTaskAction(
      ['referenceData.specialties'],
      z.strictObject({
        ...referenceSearchFields,
        mainOnly: z.boolean().optional().describe('Limit results to main medical specialties for clinic onboarding.'),
      }),
      async (req, { id, query, mainOnly, limit = 20, page = 1 }) => {
        const filters: Where[] = []
        if (id !== undefined) filters.push({ id: { equals: id } })
        if (query !== undefined) filters.push({ name: { contains: query } })
        if (mainOnly) filters.push(buildMedicalSpecialtyParentFilter(undefined))
        const found = await req.payload.find({
          collection: 'medical-specialties',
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
          catalog: 'specialties',
          items: found.docs.map(({ id, name }) => ({ id, label: name })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
} satisfies ReferenceCatalogs
