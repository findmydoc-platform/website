import { z } from 'zod'

import type { Form } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'

type SameOriginRequestContext = {
  headers: {
    authorization?: string
    cookie?: string
    'x-vercel-trusted-oidc-idp-token'?: string
  }
  origin: string
}

const formResponse = z.object({
  docs: z.array(z.looseObject({ id: z.int().positive(), title: z.string().min(1), slug: z.string() })),
})

export async function getForm(
  slug: string,
  requestContext?: SameOriginRequestContext,
): Promise<Pick<Form, 'id' | 'title' | 'slug'> | null> {
  const baseUrl = requestContext?.origin ?? getServerSideURL()
  const trimmedSlug = slug.trim()

  if (!trimmedSlug) {
    return null
  }

  const requestURL = new URL('/api/forms', baseUrl)
  requestURL.searchParams.set('where[slug][equals]', trimmedSlug)
  requestURL.searchParams.set('limit', '1')
  requestURL.searchParams.set('depth', '0')

  const authHeaders: Record<string, string> = {}
  if (requestContext?.headers.authorization) authHeaders.Authorization = requestContext.headers.authorization
  if (requestContext?.headers.cookie) authHeaders.Cookie = requestContext.headers.cookie

  const deploymentToken = requestContext?.headers['x-vercel-trusted-oidc-idp-token']
  if (deploymentToken) authHeaders['x-vercel-trusted-oidc-idp-token'] = deploymentToken

  const response = requestContext
    ? await fetch(requestURL.toString(), { cache: 'no-store', headers: authHeaders, redirect: 'error' })
    : await fetch(requestURL.toString())

  if (!response.ok) {
    throw new Error('Could not load form')
  }

  const body: unknown = await response.json()
  const form = formResponse.safeParse(body).data?.docs[0]
  return form?.slug === trimmedSlug ? form : null
}
