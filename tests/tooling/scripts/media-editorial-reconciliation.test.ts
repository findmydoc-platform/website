import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { captureEditorialMediaBaseline, reconcileEditorialMedia } from '../../../scripts/media-editorial-reconciliation'

const originalBytes = Buffer.from('synthetic original')
const variantBytes = Buffer.from('synthetic rendition')

const originalUrl = '/api/platformContentMedia/file/legacy-proof.png'
const variantUrl = '/api/platformContentMedia/file/legacy-proof-300x200.png'
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

const legacyImage = {
  id: 101,
  filename: 'legacy-proof.png',
  url: originalUrl,
  storagePath: 'editorial-v1/legacy-proof.png',
  prefix: 'editorial-v1',
  sizes: { thumbnail: { filename: 'legacy-proof-300x200.png', url: variantUrl } },
}

const expected = {
  imageId: 101,
  locale: 'de',
  postSlug: 'media-pilot-synthetic-legacy',
  files: [
    { name: 'original', url: originalUrl, key: 'editorial-v1/legacy-proof.png', sha256: hash(originalBytes) },
    { name: 'thumbnail', url: variantUrl, key: 'editorial-v1/legacy-proof-300x200.png', sha256: hash(variantBytes) },
  ],
} as const

const ports = {
  readMedia: async () => legacyImage,
  readPublishedPost: async () => ({ heroImage: 101 }),
  readFile: async (url: string) => {
    if (url === originalUrl) return originalBytes
    if (url === variantUrl) return variantBytes
    throw new Error('Unknown file link')
  },
  readObject: async (key: string) => {
    if (key === 'editorial-v1/legacy-proof.png') return originalBytes
    if (key === 'editorial-v1/legacy-proof-300x200.png') return variantBytes
    throw new Error('Unknown object')
  },
}

describe('editorial media reconciliation', () => {
  it('records legacy links only after comparing their bytes with the stored synthetic objects', async () => {
    expect(
      await captureEditorialMediaBaseline({ imageId: 101, locale: 'de', postSlug: expected.postSlug }, ports),
    ).toEqual(expected)
    await expect(
      captureEditorialMediaBaseline(
        { imageId: 101, locale: 'de', postSlug: expected.postSlug },
        {
          ...ports,
          readObject: async () => Buffer.from('other content'),
        },
      ),
    ).rejects.toThrow('file-and-object-differ')
  })

  it('stops reconciliation when a generated file is served with stale bytes', async () => {
    const readFile = async (url: string) => (url === variantUrl ? Buffer.from('stale rendition') : originalBytes)
    await expect(reconcileEditorialMedia(expected, { ...ports, readFile })).resolves.toEqual({
      ok: false,
      reason: 'changed-file-bytes',
    })
  })

  it('verifies a record whose native folder has an object key and no legacy path', async () => {
    const newPrefix = 'platform/5ad9a248'
    const newOriginal = originalUrl.replace('legacy-proof.png', 'current-proof.png')
    const newThumb = variantUrl.replace('legacy-proof', 'current-proof')
    const currentRecord = {
      id: 102,
      prefix: 'platform',
      _objectKey: '5ad9a248',
      filename: 'current-proof.png',
      url: newOriginal,
      sizes: { thumbnail: { filename: 'current-proof-300x200.png', url: newThumb } },
    }
    const current = {
      ...expected,
      imageId: 102,
      files: [
        { name: 'original', url: newOriginal, key: newPrefix + '/current-proof.png', sha256: hash(originalBytes) },
        { name: 'thumbnail', url: newThumb, key: newPrefix + '/current-proof-300x200.png', sha256: hash(variantBytes) },
      ],
    }
    const currentPorts = {
      readMedia: async () => currentRecord,
      readPublishedPost: async () => ({ heroImage: 102 }),
      readFile: async (url: string) => (url === newOriginal ? originalBytes : variantBytes),
      readObject: async (key: string) => {
        if (key === 'platform/5ad9a248/current-proof.png') return originalBytes
        if (key === 'platform/5ad9a248/current-proof-300x200.png') return variantBytes
        throw new Error('Unknown object')
      },
    }
    await expect(reconcileEditorialMedia(current, currentPorts)).resolves.toEqual({
      ok: true,
      originals: 1,
      variants: 1,
      postReferences: 1,
      legacyPath: 'absent',
    })
  })

  it('verifies the existing reference, original and generated file on every run', async () => {
    const first = await reconcileEditorialMedia(expected, ports)
    expect(first).toEqual({ ok: true, originals: 1, variants: 1, postReferences: 1, legacyPath: 'matches' })
    expect(await reconcileEditorialMedia(expected, ports)).toEqual(first)
  })
})
