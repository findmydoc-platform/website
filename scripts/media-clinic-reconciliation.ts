import { createHash } from 'node:crypto'

import { z } from 'zod'

const imageLocation = z.object({ filename: z.string().nullish(), url: z.string().nullish() })
export const clinicImageId = z.number().int().positive()
const creator = z.object({ relationTo: z.enum(['clinicStaff', 'platformStaff']), value: clinicImageId })
export const clinicImageMetadata = imageLocation.extend({
  id: clinicImageId,
  clinic: clinicImageId,
  doctor: clinicImageId.optional(),
  status: z.enum(['draft', 'published']).optional(),
  prefix: z.string().nullish(),
  _objectKey: z.string().nullish(),
  storagePath: z.string().nullish(),
  sizes: z.record(z.string(), imageLocation.nullable()).nullish(),
  alt: z.string().nullish(),
  createdBy: creator.nullish(),
})

const collectionPrefix = { clinicMedia: 'clinics', doctorMedia: 'doctors' } as const
type Collection = keyof typeof collectionPrefix
type ImageMetadata = z.infer<typeof clinicImageMetadata>
type ImageLocation = z.infer<typeof imageLocation>

type Reads = {
  origin: string
  readFile: (route: string) => Promise<Uint8Array>
  readObject: (key: string) => Promise<Uint8Array>
}

export const verifiedClinicImage = z.object({
  id: clinicImageId,
  clinic: clinicImageId,
  doctor: clinicImageId.nullable(),
  status: z.enum(['draft', 'published']).nullable(),
  createdBy: creator.nullable(),
  collection: z.enum(['clinicMedia', 'doctorMedia']),
  legacyPath: z.enum(['matches', 'differs', 'absent']),
  files: z.array(z.object({ name: z.string(), url: z.string(), key: z.string(), sha256: z.hash('sha256') })).nonempty(),
})

export function clinicImageDigest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

const safeSegment = (part: string) => /^[\w.-]+$/u.test(part) && part !== '.' && part !== '..'

export async function captureClinicImage(
  collection: Collection,
  image: ImageMetadata,
  { origin, readFile, readObject }: Reads,
): Promise<z.infer<typeof verifiedClinicImage>> {
  const folder = [image.prefix, image._objectKey].filter(Boolean).join('/') || collectionPrefix[collection]
  if (!folder.split('/').every(safeSegment)) throw new Error('ineligible-native-prefix')

  const variants = Object.entries(image.sizes ?? {}).filter(([, size]) => Boolean(size?.filename || size?.url))
  variants.sort(([left], [right]) => left.localeCompare(right))
  const files: [string, ImageLocation | null][] = [['original', image], ...variants]
  const verified = await Promise.all(
    files.map(async ([name, file]) => {
      if (!file?.filename || !file.url || !safeSegment(file.filename)) throw new Error('incomplete-file-metadata')
      const route = new URL(file.url, origin)
      const query = route.searchParams
      const validQuery = query.size === 0 || (query.size === 1 && query.get('prefix') === image.prefix)
      if (
        !validQuery ||
        route.origin !== origin ||
        route.username ||
        route.password ||
        route.hash ||
        route.pathname !== `/api/${collection}/file/${encodeURIComponent(file.filename)}`
      ) {
        throw new Error('unexpected-file-route')
      }
      const url = `${route.pathname}${route.search}`
      const key = `${folder}/${file.filename}`
      const [served, stored] = await Promise.all([readFile(url), readObject(key)])
      const sha256 = clinicImageDigest(served)
      if (sha256 !== clinicImageDigest(stored)) throw new Error('file-and-object-differ')
      return { name, url, key, sha256 }
    }),
  )

  return {
    id: image.id,
    clinic: image.clinic,
    doctor: image.doctor ?? null,
    status: image.status ?? null,
    createdBy: image.createdBy ?? null,
    collection,
    legacyPath: !image.storagePath ? 'absent' : image.storagePath === verified[0]?.key ? 'matches' : 'differs',
    files: verified,
  }
}
