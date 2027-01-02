import type { Where } from 'payload'
import { z } from 'zod'
import { postLocale } from './postDraftState'
import { referenceSearchFields, type ReferenceCatalogs } from './referenceData'
import { defineTaskAction } from './taskTools'

const referenceSearch = z.strictObject(referenceSearchFields)

function referenceFilter(id: number | undefined, ...filters: Where[]): Where | undefined {
  if (id !== undefined) filters.push({ id: { equals: id } })
  return filters.length ? { and: filters } : undefined
}

export const editorialReferenceCatalogs = {
  categories: {
    label: 'Find post categories',
    description: 'Find existing post categories by ID or title in the selected language.',
    action: defineTaskAction(
      ['referenceData.categories'],
      z.strictObject({ ...referenceSearchFields, locale: postLocale }),
      async (req, { id, query, locale, limit = 20, page = 1 }) => {
        const where = referenceFilter(id, { title: query ? { contains: query } : { exists: true } })
        const found = await req.payload.find({
          collection: 'categories',
          locale,
          fallbackLocale: false,
          depth: 0,
          limit,
          page,
          overrideAccess: false,
          req,
          where,
          sort: ['title', 'id'],
          select: { title: true },
        })
        return {
          catalog: 'categories',
          locale,
          items: found.docs.map(({ id, title }) => ({ id, label: title.slice(0, 500) })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
  tags: {
    label: 'Find post tags',
    description: 'Find existing post tags by ID or name.',
    action: defineTaskAction(
      ['referenceData.tags'],
      referenceSearch,
      async (req, { id, query, limit = 20, page = 1 }) => {
        const where = query ? referenceFilter(id, { name: { contains: query } }) : referenceFilter(id)
        const found = await req.payload.find({
          collection: 'tags',
          depth: 0,
          limit,
          page,
          overrideAccess: false,
          req,
          where,
          sort: ['name', 'id'],
          select: { name: true },
        })
        return {
          catalog: 'tags',
          items: found.docs.map(({ id, name }) => ({ id, label: name.slice(0, 500) })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
  editorialImages: {
    label: 'Find editorial images',
    description: 'Find existing editorial images by ID, filename, or alternative text.',
    action: defineTaskAction(
      ['referenceData.editorialImages'],
      referenceSearch,
      async (req, { id, query, limit = 20, page = 1 }) => {
        const where = query
          ? referenceFilter(id, { or: [{ alt: { contains: query } }, { filename: { contains: query } }] })
          : referenceFilter(id)
        const found = await req.payload.find({
          collection: 'platformContentMedia',
          depth: 0,
          limit,
          page,
          overrideAccess: false,
          req,
          where,
          sort: ['filename', 'id'],
          select: { filename: true, alt: true },
        })
        return {
          catalog: 'editorialImages',
          items: found.docs.map(({ id, filename, alt }) => ({
            id,
            label: (filename || alt || 'Editorial image').slice(0, 500),
            ...(alt ? { alt: alt.slice(0, 2_000) } : {}),
          })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
  authors: {
    label: 'Find post authors',
    description: 'Find Post author references by ID or display name.',
    action: defineTaskAction(
      ['referenceData.authors'],
      referenceSearch
        .refine(({ id, query }) => id !== undefined || query !== undefined)
        .describe('Look up a specific author reference by ID or display name.'),
      async (req, { id, query, limit = 20, page = 1 }) => {
        const names = query?.split(/\s+/) ?? []
        if (query && [...query.matchAll(/\p{L}/gu)].length < 2) {
          return { catalog: 'authors', items: [], nextPage: null }
        }
        const where = referenceFilter(
          id,
          ...names.map((part): Where => {
            const literal = part.replaceAll(/[\\%_]/g, '\\$&')
            return { or: [{ firstName: { contains: literal } }, { lastName: { contains: literal } }] }
          }),
        )
        const found = await req.payload.find({
          collection: 'platformStaff',
          depth: 0,
          limit,
          page,
          overrideAccess: false,
          req,
          where,
          sort: ['lastName', 'firstName', 'id'],
          select: { firstName: true, lastName: true },
        })
        return {
          catalog: 'authors',
          items: found.docs.map(({ id, firstName, lastName }) => ({
            id,
            displayName:
              [firstName?.trim(), lastName?.trim()].filter(Boolean).join(' ').slice(0, 500) || 'Unknown author',
          })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
  },
} satisfies ReferenceCatalogs
