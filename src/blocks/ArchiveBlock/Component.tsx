import type { PostSummaryDoc } from '@/utilities/content/serverData/posts'
import type { Post, ArchiveBlock as ArchiveBlockProps } from '@/payload-types'
import { DEFAULT_CONTENT_LOCALE, type ContentLocaleContext } from '@/utilities/contentLocalization'
import { loadAiImageDisclosureSettings } from '@/features/aiImageDisclosure/loadAiImageDisclosureSettings'
import type { AiImageDisclosureSettings } from '@/features/aiImageDisclosure/display'

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import React from 'react'
import RichText from '@/blocks/_shared/RichText'
import type { MapCmsLinkHref } from '@/blocks/_shared/utils'

import { CollectionArchive } from '@/components/organisms/CollectionArchive'
import { Container } from '@/components/molecules/Container'
import { normalizePost } from '@/utilities/blog/normalizePost'
import { findPublishedPostsPage } from '@/utilities/content/serverData'

type ArchivePost = Partial<Post> & Pick<PostSummaryDoc, 'title' | 'slug' | 'categoryLabel'>

export const ArchiveBlock: React.FC<
  ArchiveBlockProps & {
    aiImageDisclosureSettings?: AiImageDisclosureSettings
    contentLocale?: ContentLocaleContext
    mapLinkHref?: MapCmsLinkHref
    id?: string
  }
> = async (props) => {
  const {
    aiImageDisclosureSettings: prefetchedDisclosureSettings,
    categories,
    contentLocale,
    id,
    introContent,
    limit: limitFromProps,
    mapLinkHref,
    populateBy,
    selectedDocs,
  } = props

  const limit = limitFromProps ?? 10

  let posts: ArchivePost[] = []

  if (populateBy === 'collection') {
    const payload = await getPayload({ config: configPromise })

    const flattenedCategories = categories?.map((category) => {
      if (typeof category === 'object') return category.id
      else return category
    })

    const fetchedPosts = await findPublishedPostsPage(payload, {
      contentLocale,
      limit,
      pagination: false,
      where:
        flattenedCategories && flattenedCategories.length > 0
          ? {
              categories: {
                in: flattenedCategories,
              },
            }
          : undefined,
    })

    posts = fetchedPosts.docs as ArchivePost[]
  } else {
    if (selectedDocs?.length) {
      const selectedValues = selectedDocs.map((post) => post.value)
      const selectedObjects = selectedValues.filter(
        (value): value is Post => typeof value === 'object' && value !== null,
      )
      const selectedIds = selectedValues
        .map((value) => (typeof value === 'object' && value !== null ? value.id : value))
        .filter((value): value is number => typeof value === 'number')

      if (selectedIds.length === 0) {
        posts = selectedObjects
      } else {
        const payload = await getPayload({ config: configPromise })
        const fetchedPosts = await findPublishedPostsPage(payload, {
          contentLocale,
          limit: selectedIds.length,
          pagination: false,
          where: {
            id: {
              in: selectedIds,
            },
          },
        })
        const fetchedMap = new Map(fetchedPosts.docs.map((doc) => [doc.id, doc]))
        posts = selectedValues
          .map((value) => {
            if (typeof value === 'object' && value !== null) {
              return { ...value, categoryLabel: fetchedMap.get(value.id)?.categoryLabel }
            }
            if (typeof value === 'number') return fetchedMap.get(value)
            return null
          })
          .filter((value): value is Exclude<typeof value, null | undefined> => value != null)
      }
    }
  }

  const aiImageDisclosureSettings =
    prefetchedDisclosureSettings ??
    (await loadAiImageDisclosureSettings(contentLocale?.locale ?? DEFAULT_CONTENT_LOCALE, {
      live: Boolean(mapLinkHref),
    }))

  // Normalize posts to presentational props
  const formattedPosts = posts.map((post) => {
    const formatted = normalizePost(post, { contentLocale, aiImageDisclosureSettings })
    return mapLinkHref ? { ...formatted, href: mapLinkHref(formatted.href) } : formatted
  })

  return (
    <div className="my-16" id={`block-${id}`}>
      {introContent && (
        <Container className="mb-16">
          <RichText
            className="ml-0 max-w-3xl"
            contentLocale={contentLocale}
            data={introContent}
            enableGutter={false}
            mapLinkHref={mapLinkHref}
          />
        </Container>
      )}
      <CollectionArchive posts={formattedPosts} />
    </div>
  )
}
