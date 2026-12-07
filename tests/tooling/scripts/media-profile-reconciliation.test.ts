import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { observeProfileImage, reconcileProfileImage } from '../../../scripts/media-profile-reconciliation'

const original = Buffer.from('synthetic profile image')
const variant = Buffer.from('synthetic profile thumbnail')
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const marker = 'profile-media-migration-aa524c86'
const originalName = `21-aabbcc-${marker}.png`
const variantName = `${marker}-300x169.png`
const fileRoute = '/api/userProfileMedia/file'
const reference = {
  imageId: 17,
  owner: { relationTo: 'patients', value: 21 },
  marker,
  originalSha256: sha256(original),
} as const
const media = {
  id: 17,
  user: reference.owner,
  filename: originalName,
  url: `${fileRoute}/${originalName}?prefix=historical%2Fprofiles`,
  prefix: 'historical/profiles',
  storagePath: `historical/profiles/${originalName}`,
  sizes: {
    medium: { filename: null, url: null },
    thumbnail: { filename: variantName, url: `${fileRoute}/${variantName}` },
  },
}

function bytesFor(key: string) {
  if (key.endsWith(`/${originalName}`)) return original
  if (key.endsWith(`/${variantName}`)) return variant
  throw new Error('unrecognized-fixture')
}

const reads = {
  readPrincipal: async () => ({ id: 21, profileImage: 17 }),
  readMedia: async () => media,
  readFile: async (route: string) => {
    if (!route.startsWith(`${fileRoute}/`)) throw new Error('unexpected-application-route')
    return bytesFor(route.split('?')[0] ?? '')
  },
  readObject: async (key: string) => {
    if (!key.startsWith('historical/profiles/')) throw new Error('unexpected-storage-prefix')
    return bytesFor(key)
  },
}

describe('profile media reconciliation', () => {
  it('records the linked profile image, original, and generated files at their existing locations', async () => {
    await expect(observeProfileImage(reference, reads)).resolves.toEqual({
      files: [
        {
          name: 'original',
          route: `${fileRoute}/${originalName}?prefix=historical%2Fprofiles`,
          key: `historical/profiles/${originalName}`,
          sha256: sha256(original),
        },
        {
          name: 'thumbnail',
          route: `${fileRoute}/${variantName}`,
          key: `historical/profiles/${variantName}`,
          sha256: sha256(variant),
        },
      ],
      legacyPath: 'matches',
    })
  })

  it('stops if an existing object would resolve to a different location after enabling native metadata', async () => {
    const baseline = await observeProfileImage(reference, reads)
    const changedReads = {
      ...reads,
      readMedia: async () => ({ ...media, _objectKey: 'replacement-folder', storagePath: null }),
      readObject: async (key: string) => {
        if (!key.startsWith('historical/profiles/replacement-folder/')) throw new Error('expected-native-folder')
        return bytesFor(key)
      },
    }

    await expect(reconcileProfileImage(reference, baseline.files, changedReads)).rejects.toThrow(
      'changed-profile-file-location',
    )
  })

  it('can reconcile the same files twice with no persisted legacy path', async () => {
    const baseline = await observeProfileImage(reference, reads)
    const nativeReads = { ...reads, readMedia: async () => ({ ...media, storagePath: null }) }
    const expected = { files: baseline.files, legacyPath: 'absent' }

    await expect(reconcileProfileImage(reference, baseline.files, nativeReads)).resolves.toEqual(expected)
    await expect(reconcileProfileImage(reference, baseline.files, nativeReads)).resolves.toEqual(expected)
  })

  it('does not open files when the profile image belongs to a principal from a different collection', async () => {
    await expect(
      observeProfileImage(reference, {
        ...reads,
        readMedia: async () => ({ ...media, user: { relationTo: 'platformStaff', value: 21 } }),
        readFile: async () => {
          throw new Error('opened-unexpected-file')
        },
      }),
    ).rejects.toThrow('changed-profile-image-owner')
  })

  it.each(['unexpected=fixture', 'prefix=other', 'prefix=historical%2Fprofiles&prefix=historical%2Fprofiles'])(
    'rejects a file link with a mismatched or unexpected query (%s)',
    async (query) => {
      await expect(
        observeProfileImage(reference, {
          ...reads,
          readMedia: async () => ({ ...media, url: `${fileRoute}/${originalName}?${query}` }),
        }),
      ).rejects.toThrow('unexpected-profile-file-route')
    },
  )
})
