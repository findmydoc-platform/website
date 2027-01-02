import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { unstable_cache } from 'next/cache'
import { buildCollectionTag, buildSurfaceTag } from '@/utilities/cachePolicy'

export async function getRedirects(depth = 0) {
  const payload = await getPayload({ config: configPromise })

  const { docs: redirects } = await payload.find({
    collection: 'redirects',
    depth,
    limit: 0,
    pagination: false,
  })

  return redirects
}

export const getCachedRedirects = () =>
  unstable_cache(async () => getRedirects(), ['redirects'], {
    tags: [buildCollectionTag('redirects'), buildSurfaceTag('redirects')],
  })
