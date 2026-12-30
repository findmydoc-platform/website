import { cache } from 'react'

import { findPostBySlug, getCachedPublicPostRoute } from '@/utilities/content/serverData'
import { resolveDraftPayload } from './resolveDraftPayload'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { buildPostPath } from '@/utilities/cachePolicy'

export const resolvePost = cache(async (slug: string, pathLocale: ContentLocale, previewLocale: ContentLocale) => {
  const draftPayload = await resolveDraftPayload()
  if (!draftPayload) {
    const route = await getCachedPublicPostRoute(slug, pathLocale)
    return { draft: false, route }
  }

  const post = await findPostBySlug(draftPayload, slug, true, { locale: previewLocale, fallbackLocale: false })
  const route = post?.slug
    ? { post, locale: previewLocale, canonicalPath: buildPostPath(post.slug, previewLocale), languagePaths: undefined }
    : null
  return { draft: true, route }
})
