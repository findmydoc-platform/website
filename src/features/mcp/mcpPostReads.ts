import type { Where } from 'payload'
import { z } from 'zod'
import { postDraftStatus, postLocale, readEnglishDraftAdvisory, readPostDraftState } from './postDraftState'
import { taskId, taskPagination } from './taskInputs'
import { defineGroupedTaskTool, defineTaskAction } from './taskTools'

const maxDraftReadBytes = 260_000

export const readPosts = defineGroupedTaskTool(
  'readPosts',
  'Find Posts or read the current draft and revision for exactly one language. The German read can include a missing-English advisory. For publication in both languages, read both before asking the operator to confirm. If either draft is missing, report that language and do not publish either. Stop if the draft needed for the preview cannot be read.',
  {
    search: defineTaskAction(
      ['postEditorial.read'],
      z.strictObject({
        query: z.string().trim().min(1).max(100).optional(),
        locale: postLocale,
        ...taskPagination,
      }),
      async (req, { query, locale, page = 1, limit = 20 }) => {
        const where: Where = { title: { exists: true } }
        if (query) where.or = [{ title: { contains: query } }, { slug: { contains: query } }]
        const found = await req.payload.find({
          collection: 'posts',
          locale,
          draft: true,
          fallbackLocale: false,
          depth: 0,
          overrideAccess: false,
          req,
          where,
          sort: ['-updatedAt', 'id'],
          page,
          limit,
          select: { title: true, slug: true, _status: true },
        })
        return {
          locale,
          items: found.docs.map(({ id, title, slug, _status }) => ({
            id,
            title: title?.slice(0, 500) ?? null,
            slug: slug?.slice(0, 250) ?? null,
            status: postDraftStatus(title, _status),
          })),
          nextPage: found.nextPage ?? null,
        }
      },
    ),
    read: defineTaskAction(
      ['postEditorial.read'],
      z.strictObject({ id: taskId, locale: postLocale }),
      async (req, { id, locale }) => {
        const draft = await readPostDraftState(req, id, locale)
        const advisory =
          locale === 'de' && draft.status !== 'missing_draft' ? await readEnglishDraftAdvisory(req, id) : undefined
        const result = advisory ? { ...draft, advisory } : draft
        if (Buffer.byteLength(JSON.stringify(draft.data), 'utf8') <= maxDraftReadBytes) return result
        return { ...result, data: null, dataOmitted: true }
      },
    ),
  },
)
