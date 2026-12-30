import { beforeOperationNormalizeImageEdits } from '@/hooks/media/normalizeImageEdits'
import type { CollectionConfig } from 'payload'
import path from 'path'
import { fileURLToPath } from 'url'

import { anyone } from '@/access/anyone'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { beforeChangePlatformContentMedia } from './hooks/beforeChangePlatformContentMedia'
import { stableIdBeforeChangeHook, stableIdField } from '@/collections/common/stableIdField'
import {
  buildMediaAltField,
  buildLocalizedMediaAltField,
  buildLocalizedMediaCaptionField,
  buildMediaCaptionField,
  buildMediaCreatedByField,
  buildMediaPrefixField,
  buildMediaStoragePathField,
  buildMediaUploadConfig,
} from '@/collections/common/mediaCollection'
import { afterErrorLogMediaUploadError, beforeOperationCaptureMediaUpload } from '@/hooks/media/uploadLogging'
import { beforeOperationPrepareUploadFilename } from '@/hooks/media/prepareUploadFilename'
import { beforeOperationValidateMediaUpload } from '@/hooks/media/validateMediaUpload'
import {
  revalidateDeletedPlatformContentMediaConsumers,
  revalidatePlatformContentMediaConsumers,
} from '@/hooks/media/revalidateMediaConsumers'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export const PlatformContentMedia: CollectionConfig = {
  slug: 'platformContentMedia',
  admin: {
    group: 'Content & Media',
    description: 'Media used on public pages and blocks',
    defaultColumns: ['alt', 'createdBy'],
    components: {
      edit: {
        Upload: '@/app/(payload)/components/PolicyAwareUpload',
      },
    },
  },
  access: {
    read: anyone,
    create: ({ req }) => isPlatformStaff({ req }),
    update: ({ req }) => isPlatformStaff({ req }),
    delete: ({ req }) => isPlatformStaff({ req }),
  },
  trash: true,
  hooks: {
    afterChange: [revalidatePlatformContentMediaConsumers],
    afterDelete: [revalidateDeletedPlatformContentMediaConsumers],
    afterError: [afterErrorLogMediaUploadError],
    beforeChange: [stableIdBeforeChangeHook, beforeChangePlatformContentMedia],
    beforeOperation: [
      beforeOperationNormalizeImageEdits,
      beforeOperationValidateMediaUpload,
      beforeOperationPrepareUploadFilename,
      beforeOperationCaptureMediaUpload({
        storagePrefix: 'platform',
      }),
    ],
  },
  fields: [
    stableIdField(),
    buildMediaAltField({ label: 'Default alt text' }),
    buildMediaCaptionField({ label: 'Default caption' }),
    buildLocalizedMediaAltField(),
    buildLocalizedMediaCaptionField(),
    buildMediaCreatedByField({
      relationTo: 'platformStaff',
    }),
    buildMediaStoragePathField(),
    buildMediaPrefixField(),
  ],
  upload: buildMediaUploadConfig({
    staticDir: path.resolve(dirname, '../../public/platform-media'),
  }),
}
