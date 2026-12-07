import { createHash } from 'node:crypto'

type FileMetadata = {
  filename?: string | null
  url?: string | null
}
type Media = FileMetadata & {
  id: number
  prefix?: string | null
  _objectKey?: string | null
  storagePath?: string | null
  sizes?: Record<string, FileMetadata | null> | null
}
type EditorialFile = {
  name: string
  url: string
  key: string
}
type VerifiedFile = EditorialFile & { sha256: string }

export type EditorialMediaReference = {
  imageId: number
  locale: string
  postSlug: string
}
export type EditorialMediaBaseline = EditorialMediaReference & { files: readonly VerifiedFile[] }

type ReconciliationReads = {
  readMedia: (id: number) => Promise<Media>
  readPublishedPost: (slug: string, locale: string) => Promise<{ heroImage?: unknown }>
  readFile: (path: string) => Promise<Uint8Array>
  readObject: (key: string) => Promise<Uint8Array>
}

function fileMetadata(name: string, metadata: FileMetadata, folder: string): EditorialFile {
  const { filename, url } = metadata
  if (!filename || !url || /[/\\]/.test(filename) || filename === '.' || filename === '..') {
    throw new Error('incomplete-file-metadata')
  }
  const route = new URL(url, 'https://website.example')
  if (route.pathname !== `/api/platformContentMedia/file/${encodeURIComponent(filename)}`) {
    throw new Error('unexpected-file-route')
  }

  return { name, url: `${route.pathname}${route.search}`, key: `${folder}/${filename}` }
}

function filesFor(media: Media): [EditorialFile, ...EditorialFile[]] {
  // Non-composite Payload reads use the stored prefix (including legacy prefixes)
  // and optional object key, falling back to the configured collection prefix.
  const segments = [media.prefix, media._objectKey].filter(Boolean)
  const folder = segments.length ? segments.join('/') : 'platform'
  if (folder.split('/').some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))) {
    throw new Error('noncanonical-object-prefix')
  }

  const original = fileMetadata('original', media, folder)
  const variants = Object.entries(media.sizes ?? {})
    .filter((entry): entry is [string, FileMetadata] => Boolean(entry[1]?.filename || entry[1]?.url))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, metadata]) => fileMetadata(name, metadata, folder))
  return [original, ...variants]
}

export function editorialFileDigest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function captureEditorialMediaBaseline(reference: EditorialMediaReference, reads: ReconciliationReads) {
  const { imageId, postSlug, locale } = reference
  const [media, post] = await Promise.all([reads.readMedia(imageId), reads.readPublishedPost(postSlug, locale)])
  if (media.id !== imageId || post.heroImage !== imageId) throw new Error('changed-post-reference')

  const files = await Promise.all(
    filesFor(media).map(async (file) => {
      const [download, object] = await Promise.all([reads.readFile(file.url), reads.readObject(file.key)])
      const sha256 = editorialFileDigest(download)
      if (sha256 !== editorialFileDigest(object)) throw new Error('file-and-object-differ')
      return { ...file, sha256 }
    }),
  )
  return { ...reference, files }
}

export async function reconcileEditorialMedia(baseline: EditorialMediaBaseline, reads: ReconciliationReads) {
  const { imageId, postSlug, locale } = baseline
  const [media, post] = await Promise.all([reads.readMedia(imageId), reads.readPublishedPost(postSlug, locale)])
  const files = filesFor(media)
  if (media.id !== imageId || post.heroImage !== imageId) {
    return { ok: false, reason: 'changed-post-reference' } as const
  }
  if (files.length !== baseline.files.length) {
    return { ok: false, reason: 'changed-file-count' } as const
  }

  for (const file of files) {
    const expected = baseline.files.find(({ name }) => name === file.name)
    if (!expected || file.url !== expected.url || file.key !== expected.key) {
      return { ok: false, reason: 'changed-file-location' } as const
    }
    const [download, object] = await Promise.all([reads.readFile(expected.url), reads.readObject(expected.key)])
    if (editorialFileDigest(download) !== expected.sha256 || editorialFileDigest(object) !== expected.sha256) {
      return { ok: false, reason: 'changed-file-bytes' } as const
    }
  }

  const [original, ...variants] = files
  return {
    ok: true,
    originals: 1,
    variants: variants.length,
    postReferences: 1,
    legacyPath: !media.storagePath ? 'absent' : media.storagePath === original.key ? 'matches' : 'differs',
  } as const
}
