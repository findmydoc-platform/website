import type { Where } from 'payload'
import { z } from 'zod'
import { clinicAssignmentRelationId } from '@/auth/utilities/clinicStaffAssignment'
import { CONTENT_LOCALES } from '@/utilities/contentLocalization'
import { referenceSearchFields, type ReferenceCatalogs } from './referenceData'
import { taskId } from './taskInputs'
import { defineTaskAction } from './taskTools'

function matchingReference(id: number | undefined, query: string | undefined, fields: string[]): Where | undefined {
  const filters: Where[] = []
  if (id !== undefined) filters.push({ id: { equals: id } })
  if (query !== undefined) filters.push({ or: fields.map((field) => ({ [field]: { contains: query } })) })
  return filters.length ? { and: filters } : undefined
}

export const clinicReferenceCatalogs = {
  countries: {
    label: 'Find countries',
    description: 'Find existing countries by name, ISO code or ID.',
    action: defineTaskAction(
      ['referenceData.countries'],
      z.strictObject(referenceSearchFields),
      async (req, { id, query, page = 1, limit = 20 }) => {
        const found = await req.payload.find({
          collection: 'countries',
          where: matchingReference(id, query, ['name', 'isoCode']),
          select: { name: true, isoCode: true },
          sort: ['name', 'id'],
          page,
          limit,
          depth: 0,
          overrideAccess: false,
          req,
        })
        return {
          catalog: 'countries',
          items: found.docs.map(({ id, name, isoCode }) => ({ id, label: name, isoCode })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
  cities: {
    label: 'Find cities',
    description: 'Find existing cities by name or ID, optionally within a country and by localized name.',
    action: defineTaskAction(
      ['referenceData.cities'],
      z.strictObject({
        ...referenceSearchFields,
        countryId: taskId.optional(),
        locale: z.enum(CONTENT_LOCALES).optional(),
      }),
      async (req, { id, query, countryId, locale, page = 1, limit = 20 }) => {
        const matching = matchingReference(id, query, ['name', 'displayName'])
        const found = await req.payload.find({
          collection: 'cities',
          where: countryId === undefined ? matching : { ...matching, country: { equals: countryId } },
          select: { name: true, displayName: true, country: true },
          sort: ['name', 'id'],
          page,
          limit,
          depth: 0,
          locale,
          fallbackLocale: false,
          overrideAccess: false,
          req,
        })
        return {
          catalog: 'cities',
          items: found.docs.map(({ id, name, displayName, country }) => ({
            id,
            label: displayName || name,
            countryId: clinicAssignmentRelationId(country),
          })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
  accreditations: {
    label: 'Find accreditations',
    description: 'Find existing accreditations by name, abbreviation, country or ID.',
    action: defineTaskAction(
      ['referenceData.accreditations'],
      z.strictObject(referenceSearchFields),
      async (req, { id, query, page = 1, limit = 20 }) => {
        const found = await req.payload.find({
          collection: 'accreditation',
          where: matchingReference(id, query, ['name', 'abbreviation', 'country']),
          select: { name: true, abbreviation: true, country: true },
          sort: ['name', 'id'],
          page,
          limit,
          depth: 0,
          overrideAccess: false,
          req,
        })
        return {
          catalog: 'accreditations',
          items: found.docs.map(({ id, name, abbreviation, country }) => ({ id, label: name, abbreviation, country })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
} satisfies ReferenceCatalogs
