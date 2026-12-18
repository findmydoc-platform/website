import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { runMcpPostDraftWrite } from './mcpPostDraftWrite'
import {
  missingEnglishDraftAdvisory,
  postDraftRevision,
  postDraftStatus,
  postLocale,
  readEnglishDraftAdvisory,
  readPostDraftState,
} from './postDraftState'
import { taskId } from './taskInputs'
import { defineGroupedTaskTool, defineTaskAction, McpTaskError, type TaskGrantSection } from './taskTools'

const relationList = z.array(taskId).max(50).optional()
const requiredTitle = z.string().trim().min(1).max(500)

const postDraftFields = {
  title: requiredTitle,
  slug: z.string().trim().min(1).max(250).optional(),
  excerpt: z.string().max(5_000).optional(),
  content: z
    .object({
      root: z.object({
        type: z.literal('root'),
        children: z.array(z.looseObject({ type: z.string(), version: z.number() })).max(2_000),
        direction: z.enum(['ltr', 'rtl']).nullable(),
        format: z.enum(['left', 'start', 'center', 'right', 'end', 'justify', '']),
        indent: z.number(),
        version: z.number(),
      }),
    })
    .refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 200_000)
    .optional(),
  heroImage: taskId.nullable().optional(),
  categories: relationList,
  tags: relationList,
  authors: relationList,
  relatedPosts: relationList,
  meta: z
    .object({
      title: z.string().max(500).nullable().optional(),
      description: z.string().max(5_000).nullable().optional(),
      image: taskId.nullable().optional(),
    })
    .strict()
    .optional(),
}

const createInput = z.strictObject({ locale: z.literal('de'), data: z.object(postDraftFields).strict() })
const updateInput = z.strictObject({
  id: taskId,
  locale: postLocale,
  expectedRevision: postDraftRevision,
  data: z
    .object(postDraftFields)
    .partial()
    .strict()
    .refine((data) => Object.keys(data).length > 0),
})

type DraftData = z.infer<typeof updateInput>['data']

async function verifyAttachments(req: PayloadRequest, data: DraftData) {
  const references = {
    platformContentMedia: [data.heroImage, data.meta?.image],
    categories: data.categories ?? [],
    tags: data.tags ?? [],
    platformStaff: data.authors ?? [],
    posts: data.relatedPosts ?? [],
  } as const

  for (const collection of ['platformContentMedia', 'categories', 'tags', 'platformStaff', 'posts'] as const) {
    const ids = [...new Set(references[collection].filter((value) => typeof value === 'number'))]
    if (!ids.length) continue
    const { docs } = await req.payload.find({
      collection,
      depth: 0,
      pagination: false,
      overrideAccess: false,
      req,
      select: { createdAt: true },
      where: { id: { in: ids } },
    })
    if (docs.length !== ids.length)
      throw new McpTaskError('invalid_input', `Some ${collection} references are unavailable.`)
  }
}

export const postEditorialGrantSection: TaskGrantSection = {
  name: 'postEditorial',
  label: 'Blog posts',
  description: 'Choose who can read, prepare, and publish localized posts or upload images.',
  grants: {
    read: { label: 'Read posts', description: 'Find posts and read the selected draft language.' },
    createDraft: { label: 'Create drafts', description: 'Start a new German draft.' },
    editDraft: { label: 'Edit drafts', description: 'Save a German or English draft on an existing post.' },
    publish: { label: 'Publish posts', description: 'Publish the selected language of a post.' },
    uploadImage: { label: 'Upload editorial images', description: 'Upload an image with alt text, up to 3.1 MB.' },
  },
}

export const managePostDraft = defineGroupedTaskTool(
  'managePostDraft',
  'Start a German Post draft or save changes to German or English on an existing Post. Attachments are shared across languages. If the result includes a missing-English advisory, tell the operator and offer to prepare an English draft.',
  {
    create: defineTaskAction(
      ['postEditorial.createDraft'],
      createInput,
      async (req, { data, locale }) => {
        await verifyAttachments(req, data)
        const post = await req.payload.create({
          collection: 'posts',
          data,
          depth: 0,
          draft: true,
          fallbackLocale: false,
          locale,
          overrideAccess: false,
          req,
        })
        return { id: post.id, locale, status: 'draft', advisory: missingEnglishDraftAdvisory }
      },
      { write: true },
    ),
    edit: defineTaskAction(
      ['postEditorial.editDraft'],
      updateInput,
      (req, { data, expectedRevision, id, locale }) =>
        runMcpPostDraftWrite(req, async (assertOwned) => {
          const draft = await readPostDraftState(req, id, locale)
          if (draft.revision !== expectedRevision) throw new McpTaskError('conflict')
          if (data.relatedPosts?.includes(id)) throw new McpTaskError('invalid_input')
          await verifyAttachments(req, data)
          const germanSaveAdvisory = locale === 'de' ? await readEnglishDraftAdvisory(req, id) : undefined
          assertOwned()
          const post = await req.payload.update({
            collection: 'posts',
            id,
            data,
            depth: 0,
            draft: true,
            fallbackLocale: false,
            locale,
            overrideAccess: false,
            overrideLock: false,
            req,
          })
          const advisory =
            locale === 'en' && postDraftStatus(post.title) === 'missing_draft'
              ? missingEnglishDraftAdvisory
              : germanSaveAdvisory
          return { id: post.id, locale, status: 'draft', ...(advisory ? { advisory } : {}) }
        }),
      { write: true },
    ),
  },
)
