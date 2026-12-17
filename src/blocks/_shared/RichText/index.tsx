import { MediaBlock, type ResolveImageDisclosure } from '@/blocks/MediaBlock/Component'
import { DefaultNodeTypes, SerializedBlockNode } from '@payloadcms/richtext-lexical'
import { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import {
  JSXConvertersFunction,
  LinkJSXConverter,
  RichText as RichTextWithoutBlocks,
} from '@payloadcms/richtext-lexical/react'

import type {
  BannerBlock as BannerBlockProps,
  CallToActionBlock as CTABlockProps,
  MediaBlock as MediaBlockProps,
} from '@/payload-types'
import { BannerBlock } from '@/blocks/Banner/Component'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { resolveHrefFromReference, type MapCmsLinkHref } from '@/blocks/_shared/utils'
import { cn } from '@/utilities/ui'
import { containerVariants } from '@/components/molecules/Container'
import type { ContentLocaleContext } from '@/utilities/contentLocalization'

const linkConverters = LinkJSXConverter({})

type NodeTypes = DefaultNodeTypes | SerializedBlockNode<CTABlockProps | MediaBlockProps | BannerBlockProps>

const createJsxConverters =
  (
    contentLocale?: ContentLocaleContext,
    mapLinkHref?: MapCmsLinkHref,
    resolveImageDisclosure?: ResolveImageDisclosure,
  ): JSXConvertersFunction<NodeTypes> =>
  ({ defaultConverters }) => ({
    ...defaultConverters,
    ...linkConverters,
    link: ({ node, nodesToJSX }) => {
      const isInternal = node.fields.linkType === 'internal'
      const href = isInternal
        ? node.fields.doc && resolveHrefFromReference(node.fields.doc, contentLocale)
        : (node.fields.url ?? '')
      const children = nodesToJSX({ nodes: node.children })
      if (isInternal && !href) return <>{children}</>

      const newTab = node.fields.newTab
      const linkHref = mapLinkHref && href ? mapLinkHref(href) : href
      return (
        <a
          className="text-link"
          href={linkHref ?? undefined}
          rel={newTab ? 'noopener noreferrer' : undefined}
          target={newTab ? '_blank' : undefined}
        >
          {children}
        </a>
      )
    },
    blocks: {
      banner: ({ node }) => (
        <BannerBlock
          {...node.fields}
          className="col-start-2 mb-4"
          contentLocale={contentLocale}
          mapLinkHref={mapLinkHref}
        />
      ),
      mediaBlock: ({ node }) => (
        <MediaBlock
          className="col-span-3 col-start-1"
          imgClassName="m-0"
          {...node.fields}
          captionClassName="mx-auto max-w-3xl"
          contentLocale={contentLocale}
          mapLinkHref={mapLinkHref}
          enableGutter={false}
          disableInnerContainer={true}
          resolveImageDisclosure={resolveImageDisclosure}
        />
      ),
      cta: ({ node }) => <CallToActionBlock {...node.fields} contentLocale={contentLocale} mapLinkHref={mapLinkHref} />,
    },
  })

type Props = {
  data: SerializedEditorState
  contentLocale?: ContentLocaleContext
  mapLinkHref?: MapCmsLinkHref
  resolveImageDisclosure?: ResolveImageDisclosure
  enableGutter?: boolean
  enableProse?: boolean
} & React.HTMLAttributes<HTMLDivElement>

export default function RichText(props: Props) {
  const {
    className,
    contentLocale,
    mapLinkHref,
    resolveImageDisclosure,
    enableProse = true,
    enableGutter = true,
    ...rest
  } = props

  return (
    <RichTextWithoutBlocks
      converters={createJsxConverters(contentLocale, mapLinkHref, resolveImageDisclosure)}
      className={cn(
        {
          [containerVariants({ variant: 'default' })]: enableGutter,
          'max-w-none': !enableGutter,
          'md:prose-md mx-auto prose-sm sm:prose': enableProse,
        },
        className,
      )}
      {...rest}
    />
  )
}
