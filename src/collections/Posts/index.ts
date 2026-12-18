import { slugField } from '@/fields/slugField'
import type { CollectionConfig, Field } from 'payload'

import { Banner } from '../../blocks/Banner/config'
import { MediaBlock } from '../../blocks/MediaBlock/config'
import { generatePreviewPath } from '../../utilities/generatePreviewPath'
import { populateAuthors } from './hooks/populateAuthors'
import { requireMcpPostDraftTransaction } from './mcpDraftWriteContext'
import {
  capturePostBeforeChange,
  capturePostBeforeDelete,
  capturePostDraftSaveIntent,
  revalidateDelete,
  revalidatePost,
} from './hooks/revalidatePost'
import {
  constrainPublicLocalizedRead,
  readLocalizedPublicationAccess,
} from '@/collections/common/localizedPublicationAccess'
import {
  MetaDescriptionField,
  MetaImageField,
  MetaTitleField,
  OverviewField,
  PreviewField,
} from '@payloadcms/plugin-seo/fields'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { beforeChangePublishedAt } from '@/hooks/publishedAt'
import {
  BlocksFeature,
  FixedToolbarFeature,
  HeadingFeature,
  HorizontalRuleFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import { stableIdBeforeChangeHook, stableIdField } from '@/collections/common/stableIdField'

export const Posts: CollectionConfig<'posts'> = {
  slug: 'posts',
  access: {
    create: ({ req }) => isPlatformStaff({ req }),
    delete: ({ req }) => isPlatformStaff({ req }),
    read: readLocalizedPublicationAccess,
    readVersions: isPlatformStaff,
    update: ({ req }) => isPlatformStaff({ req }),
  },
  // This config controls what's populated by default when a post is referenced
  // https://payloadcms.com/docs/queries/select#defaultpopulate-collection-config-property
  // Type safe if the collection slug generic is passed to `CollectionConfig` - `CollectionConfig<'posts'>
  defaultPopulate: {
    title: true,
    slug: true,
    heroImage: true,
    categories: true,
    meta: {
      image: true,
      description: true,
    },
  },
  admin: {
    group: 'Content & Media',
    defaultColumns: ['title', 'slug', 'updatedAt'],
    description: 'Articles shown on the site',
    livePreview: {
      url: ({ data, req }) => {
        const path = generatePreviewPath({
          slug: typeof data?.slug === 'string' ? data.slug : '',
          collection: 'posts',
          req,
        })

        return path
      },
    },
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: typeof data?.slug === 'string' ? data.slug : '',
        collection: 'posts',
        req,
      }),
    useAsTitle: 'title',
  },
  hooks: {
    beforeOperation: [capturePostDraftSaveIntent, constrainPublicLocalizedRead],
    beforeChange: [
      stableIdBeforeChangeHook,
      capturePostBeforeChange,
      beforeChangePublishedAt({
        statusKey: '_status',
        publishedAtKey: 'publishedAt',
        publishedValue: 'published',
      }),
      requireMcpPostDraftTransaction,
    ],
    beforeDelete: [capturePostBeforeDelete],
    afterChange: [revalidatePost],
    afterDelete: [revalidateDelete],
  },
  trash: true, // Enable soft delete - records are marked as deleted instead of permanently removed
  fields: [
    stableIdField(),
    {
      name: 'title',
      type: 'text',
      localized: true,
      required: true,
      admin: {
        description: 'Headline shown for the article',
      },
    },
    {
      name: 'tags',
      type: 'relationship',
      relationTo: 'tags',
      hasMany: true,
      admin: {
        description: 'Tags for this article',
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          fields: [
            {
              name: 'heroImage',
              type: 'upload',
              relationTo: 'platformContentMedia',
              admin: {
                description: 'Main image shown at the top of the article',
              },
            },
            {
              name: 'content',
              type: 'richText',
              localized: true,
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                    BlocksFeature({ blocks: [Banner, MediaBlock] }),
                    FixedToolbarFeature(),
                    InlineToolbarFeature(),
                    HorizontalRuleFeature(),
                  ]
                },
              }),
              label: false,
              required: true,
              admin: {
                description: 'Article body',
              },
            },
            {
              name: 'excerpt',
              type: 'text',
              localized: true,
              required: true,
              admin: {
                description: 'Short summary shown in previews and search results',
              },
            },
          ],
          label: 'Content',
        },
        {
          fields: [
            {
              name: 'relatedPosts',
              type: 'relationship',
              maxDepth: 0,
              admin: {
                position: 'sidebar',
                description: 'Articles shown at the end of this post',
              },
              filterOptions: ({ id }) => {
                return {
                  id: {
                    not_in: [id],
                  },
                }
              },
              hasMany: true,
              relationTo: 'posts',
            },
            {
              name: 'categories',
              type: 'relationship',
              relationTo: 'categories',
              hasMany: true,
              admin: { position: 'sidebar' },
            },
          ],
          label: 'Meta',
        },
        {
          name: 'meta',
          label: 'SEO',
          fields: [
            OverviewField({
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
              imagePath: 'meta.image',
            }),
            localizedField(
              MetaTitleField({
                hasGenerateFn: true,
              }),
            ),
            MetaImageField({
              relationTo: 'platformContentMedia',
            }),
            localizedField(MetaDescriptionField({})),
            PreviewField({
              // if the `generateUrl` function is configured
              hasGenerateFn: true,

              // field paths to match the target field for data
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
            }),
          ],
        },
      ],
    },
    {
      name: 'publishedAt',
      type: 'date',
      admin: {
        date: {
          pickerAppearance: 'dayAndTime',
        },
        position: 'sidebar',
      },
    },
    {
      name: 'authors',
      type: 'relationship',
      admin: {
        position: 'sidebar',
        description: 'Authors for this article',
      },
      hasMany: true,
      maxDepth: 1,
      relationTo: 'platformStaff',
    },
    // This virtual field projects safe public author metadata from `authors`.
    // The underlying relation remains persisted on the post document.
    {
      name: 'populatedAuthors',
      type: 'array',
      virtual: true,
      access: {
        update: () => false,
      },
      admin: {
        disabled: true,
        readOnly: true,
      },
      hooks: {
        afterRead: [populateAuthors],
      },
      fields: [
        {
          name: 'id',
          type: 'text',
        },
        {
          name: 'name',
          type: 'text',
        },
        {
          name: 'avatar',
          type: 'text',
        },
      ],
    },
    {
      name: 'legacyEnglishSlug',
      type: 'text',
      index: true,
      admin: { hidden: true },
      access: { create: () => false, update: () => false },
    },
    slugField({ localized: true }),
  ],
  versions: {
    drafts: {
      localizeStatus: true,
      autosave: {
        interval: 2000,
      },
      schedulePublish: true,
    },
    maxPerDoc: 50,
  },
}

function localizedField<T extends Field>(field: T): T {
  return {
    ...field,
    localized: true,
  }
}
