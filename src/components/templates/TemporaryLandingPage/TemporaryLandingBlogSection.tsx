import { Heading } from '@/components/atoms/Heading'
import { UiLink } from '@/components/molecules/Link'
import { BlogCard } from '@/components/organisms/Blog/BlogCard'
import type { BlogCardBaseProps } from '@/utilities/blog/normalizePost'
import type { ContentLocale } from '@/utilities/contentLocalization'

type TemporaryLandingBlogSectionProps = {
  ctaHref: string
  ctaLabel: string
  description: string
  posts: BlogCardBaseProps[]
  postsLanguage?: ContentLocale
  title: string
}

export function TemporaryLandingBlogSection({
  ctaHref,
  ctaLabel,
  description,
  posts,
  postsLanguage,
  title,
}: TemporaryLandingBlogSectionProps) {
  if (posts.length === 0) {
    return null
  }

  return (
    <section
      aria-labelledby="temporary-landing-blog-heading"
      className="@container mt-6 rounded-[24px] border border-white/74 bg-white/84 p-4 wrap-anywhere shadow-[0_28px_90px_-48px_rgba(15,23,42,0.26)] backdrop-blur-xl sm:p-5 lg:p-6"
    >
      <div className="flex flex-col gap-4 @lg:flex-row @lg:items-end @lg:justify-between @lg:gap-6">
        <div className="max-w-2xl">
          <Heading
            id="temporary-landing-blog-heading"
            as="h2"
            align="left"
            size="h4"
            className="text-2xl text-slate-950 sm:text-3xl"
          >
            {title}
          </Heading>
          <p className="mt-2 text-sm leading-6 text-slate-700 sm:text-base">{description}</p>
        </div>
        <UiLink
          appearance="outline"
          className="h-auto min-h-11 w-full shrink-0 border-slate-300 bg-white/80 whitespace-normal @lg:w-auto"
          href={ctaHref}
          label={ctaLabel}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 @lg:grid-cols-2 @lg:gap-8 @5xl:grid-cols-3">
        {posts.map((post) => (
          <BlogCard.Simple key={post.href} {...post} lang={postsLanguage} />
        ))}
      </div>
    </section>
  )
}
