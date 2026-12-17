import { createHash } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import type { PostsSelect } from '@/payload-types'
import { CONTENT_LOCALES, type ContentLocale } from '@/utilities/contentLocalization'

export const postLocale = z.enum(CONTENT_LOCALES)
export const postDraftRevision = z.string().regex(/^[0-9a-f]{64}$/)

const draftSelect = {
  _status: true,
  title: true,
  slug: true,
  excerpt: true,
  content: true,
  heroImage: true,
  categories: true,
  tags: true,
  authors: true,
  relatedPosts: true,
  meta: { title: true, description: true, image: true },
} satisfies PostsSelect<true>

function referenceId(reference: number | { id: number }): number {
  return typeof reference === 'number' ? reference : reference.id
}

export function postDraftStatus(title?: string | null, status?: 'draft' | 'published' | null) {
  if (!title?.trim()) return 'missing_draft'
  return status === 'published' ? 'published' : 'draft'
}

export const missingEnglishDraftAdvisory = {
  code: 'missing_english_draft',
  locale: 'en',
  suggestedAction: 'prepare_english_draft',
} as const

export async function readEnglishDraftAdvisory(req: PayloadRequest, id: number) {
  const post = await req.payload.findByID({
    collection: 'posts',
    id,
    locale: 'en',
    draft: true,
    fallbackLocale: false,
    depth: 0,
    disableErrors: true,
    overrideAccess: false,
    req,
    select: { title: true },
  })
  if (post && postDraftStatus(post.title) === 'missing_draft') return missingEnglishDraftAdvisory
}

export async function readPostDraftState(req: PayloadRequest, id: number, locale: ContentLocale) {
  const post = await req.payload.findByID({
    collection: 'posts',
    id,
    locale,
    draft: true,
    fallbackLocale: false,
    depth: 0,
    overrideAccess: false,
    req,
    select: draftSelect,
  })
  const status = postDraftStatus(post.title, post._status)
  const data = {
    title: post.title ?? null,
    slug: post.slug ?? null,
    excerpt: post.excerpt ?? null,
    content: post.content ?? null,
    heroImage: post.heroImage ? referenceId(post.heroImage) : null,
    categories: post.categories?.map(referenceId) ?? [],
    tags: post.tags?.map(referenceId) ?? [],
    authors: post.authors?.map(referenceId) ?? [],
    relatedPosts: post.relatedPosts?.map(referenceId) ?? [],
    meta: {
      title: post.meta?.title ?? null,
      description: post.meta?.description ?? null,
      image: post.meta?.image ? referenceId(post.meta.image) : null,
    },
  }
  // The token compares the selected language and shared references. A write to another
  // language alone does not invalidate this preview, even if the Post's updatedAt changes.
  const snapshot = { id, locale, status, data }
  const revision = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
  return { ...snapshot, revision }
}
