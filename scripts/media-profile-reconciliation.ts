import { createHash } from 'node:crypto'

export const profilePreviewOrigin = 'https://preview.findmydoc.eu'

export class ProfileProofFailure extends Error {}

type Owner = { relationTo: 'patients' | 'clinicStaff' | 'platformStaff'; value: number }
export type ProfileImageReference = {
  imageId: number
  owner: Owner
  marker: string
  originalSha256: string
}

type FileMetadata = {
  filename?: string | null
  url?: string | null
}
type Media = FileMetadata & {
  id: number
  user: Owner
  prefix?: string | null
  _objectKey?: string | null
  storagePath?: string | null
  sizes?: Record<string, FileMetadata | null> | null
}

type Reads = {
  readPrincipal: () => Promise<{ id: number; profileImage?: number | null }>
  readMedia: (imageId: number) => Promise<Media>
  readFile: (route: string) => Promise<Uint8Array>
  readObject: (key: string) => Promise<Uint8Array>
}
export type ProfileImageBaseline = readonly { name: string; route: string; key: string; sha256: string }[]

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

function describeFile(
  name: string,
  metadata: FileMetadata,
  { folder, marker, prefix }: { folder: string; marker: string; prefix?: string | null },
) {
  const { filename, url } = metadata
  if (!filename || !url || !filename.includes(marker) || !/^[\w.-]+\.png$/u.test(filename)) {
    throw new ProfileProofFailure('incomplete-synthetic-file-metadata')
  }
  const route = new URL(url, profilePreviewOrigin)
  const query = route.searchParams
  const validQuery = query.size === 0 || (query.size === 1 && Boolean(prefix) && query.get('prefix') === prefix)
  if (
    !validQuery ||
    route.origin !== profilePreviewOrigin ||
    route.username ||
    route.password ||
    route.hash ||
    route.pathname !== `/api/userProfileMedia/file/${encodeURIComponent(filename)}`
  ) {
    throw new ProfileProofFailure('unexpected-profile-file-route')
  }

  return { name, route: `${route.pathname}${route.search}`, key: `${folder}/${filename}` }
}

export async function observeProfileImage(reference: ProfileImageReference, reads: Reads) {
  const { imageId, owner, marker, originalSha256 } = reference
  const [principal, media] = await Promise.all([reads.readPrincipal(), reads.readMedia(imageId)])
  if (principal.id !== owner.value || principal.profileImage !== imageId || media.id !== imageId) {
    throw new ProfileProofFailure('changed-profile-image-reference')
  }
  if (media.user.relationTo !== owner.relationTo || media.user.value !== owner.value) {
    throw new ProfileProofFailure('changed-profile-image-owner')
  }

  // Payload uses non-composite read prefixes. Old document prefixes, if present,
  // override the collection prefix. A present native object key extends that prefix.
  const folder = [media.prefix, media._objectKey].filter(Boolean).join('/') || 'users'
  if (folder.split('/').some((part) => !/^[\w.-]+$/u.test(part) || part === '.' || part === '..')) {
    throw new ProfileProofFailure('unexpected-profile-object-prefix')
  }

  const location = { folder, marker, prefix: media.prefix }
  const original = describeFile('original', media, location)
  const variants = Object.entries(media.sizes ?? {})
    .filter((entry): entry is [string, FileMetadata] => Boolean(entry[1]?.filename || entry[1]?.url))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, metadata]) => describeFile(name, metadata, location))
  if (variants.length === 0) throw new ProfileProofFailure('missing-profile-image-variants')

  const files = await Promise.all(
    [original, ...variants].map(async (file) => {
      const [download, object] = await Promise.all([reads.readFile(file.route), reads.readObject(file.key)])
      const sha256 = digest(download)
      if (sha256 !== digest(object)) throw new ProfileProofFailure('profile-file-and-object-differ')
      if (file.name === 'original' && sha256 !== originalSha256) {
        throw new ProfileProofFailure('unexpected-profile-fixture-bytes')
      }
      return { ...file, sha256 }
    }),
  )

  const legacyPath = !media.storagePath ? 'absent' : media.storagePath === original.key ? 'matches' : 'differs'
  return { files, legacyPath } as const
}

export async function reconcileProfileImage(
  reference: ProfileImageReference,
  baseline: ProfileImageBaseline,
  reads: Reads,
) {
  const observation = await observeProfileImage(reference, reads)
  if (observation.files.length !== baseline.length) throw new ProfileProofFailure('changed-profile-file-count')

  for (const file of observation.files) {
    const previous = baseline.find(({ name }) => name === file.name)
    if (!previous || previous.route !== file.route || previous.key !== file.key) {
      throw new ProfileProofFailure('changed-profile-file-location')
    }
    if (previous.sha256 !== file.sha256) throw new ProfileProofFailure('changed-profile-file-bytes')
  }
  return observation
}
