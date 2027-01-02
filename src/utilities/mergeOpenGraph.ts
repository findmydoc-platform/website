import type { Metadata } from 'next'

import { DEFAULT_SITE_DESCRIPTION, getDefaultOpenGraphImages, SITE_NAME } from './socialPreview'

const defaultOpenGraph: Metadata['openGraph'] = {
  type: 'website',
  description: DEFAULT_SITE_DESCRIPTION,
  images: getDefaultOpenGraphImages(),
  siteName: SITE_NAME,
  title: SITE_NAME,
}

export const mergeOpenGraph = (og?: Metadata['openGraph']): Metadata['openGraph'] => {
  return {
    ...defaultOpenGraph,
    ...og,
    images: og?.images ? og.images : defaultOpenGraph.images,
  }
}
