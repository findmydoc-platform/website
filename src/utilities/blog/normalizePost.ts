import type { PostCategoryLabel } from '@/utilities/content/postCategoryLabel'
import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { getAiImageDisclosureDisplay, type AiImageDisclosureSettings } from '@/features/aiImageDisclosure/display'
import type { Post } from '@/payload-types'
import { formatDate } from './formatDate'
import { calculateReadTime } from './calculateReadTime'
import { resolveMediaImage, type ResolvedMediaImage } from '@/utilities/media/resolveMediaImage'
import { buildPostPath } from '@/utilities/content/postPaths'
import { DEFAULT_CONTENT_LOCALE, type ContentLocaleContext } from '@/utilities/contentLocalization'

export type BlogCardImageProps = Pick<ResolvedMediaImage, 'alt' | 'height' | 'src' | 'width'> &
  Partial<Pick<ResolvedMediaImage, 'quality' | 'sizes'>>

export type BlogCardAuthorProps = {
  name: string
  avatar?: string
  role?: string
}

export type BlogCardBaseProps = {
  title: string
  excerpt?: string
  href: string
  dateLabel?: string
  dateLang?: string
  readTime?: string
  category?: string
  categoryLang?: string
  image?: BlogCardImageProps
  aiDisclosure?: AiImageDisclosureDisplay
  author?: BlogCardAuthorProps
  className?: string
}

export type NormalizePostOptions = {
  aiImageDisclosureSettings?: AiImageDisclosureSettings
  contentLocale?: ContentLocaleContext
}

/**
 * Normalize a Payload Post to presentational BlogCard props
 * Handles complex Payload types (relationships, uploads) and converts to simple props
 *
 * Works with both full Post objects and partial selections from queries
 */
export function normalizePost(
  post: Partial<Post> & Pick<Post, 'title' | 'slug'> & { categoryLabel?: PostCategoryLabel },
  options: NormalizePostOptions = {},
): BlogCardBaseProps {
  const { contentLocale, aiImageDisclosureSettings } = options

  // Normalize hero image
  const heroImage = typeof post.heroImage === 'object' && post.heroImage !== null ? post.heroImage : null
  const imageProps: BlogCardImageProps | undefined = resolveMediaImage(heroImage, {
    fallbackAlt: post.title,
    usage: 'blogCard',
  })

  // Normalize author (use first populated author from populatedAuthors)
  let authorProps: BlogCardAuthorProps | undefined

  if (post.populatedAuthors && post.populatedAuthors.length > 0) {
    const firstAuthor = post.populatedAuthors[0]
    if (firstAuthor && typeof firstAuthor === 'object') {
      authorProps = {
        name: firstAuthor.name || 'Unknown',
        avatar: firstAuthor.avatar || undefined,
        role: undefined,
      }
    }
  }

  // Normalize category (use first category only)
  let categoryName: string | undefined
  if (post.categories && Array.isArray(post.categories) && post.categories.length > 0) {
    const firstCategory = post.categories[0]
    if (typeof firstCategory === 'object' && firstCategory !== null && 'title' in firstCategory) {
      categoryName = firstCategory.title as string
    }
  }

  // Format date
  const dateLocale = 'de-DE'
  const dateLabel = post.publishedAt ? formatDate(post.publishedAt, dateLocale) : ''

  // Calculate read time
  const readTime = calculateReadTime(post.content)

  return {
    title: post.title,
    excerpt: post.excerpt || undefined,
    href: buildPostPath(post.slug, contentLocale),
    dateLabel,
    dateLang: dateLabel ? dateLocale : undefined,
    readTime,
    category: post.categoryLabel?.title ?? categoryName,
    categoryLang: post.categoryLabel?.lang,
    image: imageProps,
    aiDisclosure: imageProps
      ? getAiImageDisclosureDisplay(
          heroImage?.aiDisclosure,
          contentLocale?.locale ?? DEFAULT_CONTENT_LOCALE,
          aiImageDisclosureSettings,
          heroImage?.aiDisclosureOnImage,
        )
      : undefined,
    author: authorProps,
  }
}
