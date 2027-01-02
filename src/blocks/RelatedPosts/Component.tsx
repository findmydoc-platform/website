import clsx from 'clsx'
import React from 'react'
import RichText from '@/blocks/_shared/RichText'

import type { AiImageDisclosureSettings } from '@/features/aiImageDisclosure/display'
import type { Post } from '@/payload-types'
import type { ContentLocaleContext } from '@/utilities/contentLocalization'

import { BlogCard } from '@/components/organisms/Blog/BlogCard'
import { normalizePost } from '@/utilities/blog/normalizePost'
import { formatDate } from '@/utilities/blog/formatDate'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'

type RelatedPostDoc = Partial<Post> & Pick<Post, 'title' | 'slug'>

export type RelatedPostsProps = {
  aiImageDisclosureSettings?: AiImageDisclosureSettings
  className?: string
  contentLocale?: ContentLocaleContext
  docs?: RelatedPostDoc[]
  dateLocale?: ContentLocale
  introContent?: SerializedEditorState
}

export const RelatedPosts: React.FC<RelatedPostsProps> = (props) => {
  const { aiImageDisclosureSettings, className, contentLocale, dateLocale, docs, introContent } = props

  return (
    <div className={clsx(className)}>
      {introContent && <RichText contentLocale={contentLocale} data={introContent} enableGutter={false} />}

      <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-8">
        {docs?.map((doc) => {
          if (typeof doc === 'string') return null

          const postProps = normalizePost(doc, { aiImageDisclosureSettings, contentLocale })

          return (
            <BlogCard.Overview
              key={postProps.href}
              {...postProps}
              dateLabel={dateLocale && doc.publishedAt ? formatDate(doc.publishedAt, dateLocale) : postProps.dateLabel}
              dateLang={dateLocale ?? postProps.dateLang}
              readTimeLang="en"
            />
          )
        })}
      </div>
    </div>
  )
}
