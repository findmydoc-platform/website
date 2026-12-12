import { timingSafeEqual } from 'node:crypto'
import type { Endpoint, PayloadRequest } from 'payload'
import { z } from 'zod'

import { catalogDigests } from '@/features/uiCopy/author/prepare'
import { readApprovedCatalogFiles } from '@/globals/UiCopyDelivery/catalog'
import { activeUiCopyCommit, isProductionCopyRuntime, runtimeCopyEnabled } from '@/globals/UiCopyDelivery/preview'
import { commitSha, digestHex, privateResponse } from './authorization'
import { wasCopyActive } from './records'

const path = '/ui-copy/published-state'
const productionUrl = 'https://findmydoc.eu/api' + path
const lookup = z.strictObject({ historicalCommit: commitSha.optional(), catalogCommit: commitSha.optional() })
const filesSchema = z.strictObject({ de: z.string().max(400_000), en: z.string().max(400_000) })
const remoteState = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('disabled') }),
  z.strictObject({ state: z.literal('uninitialized') }),
  z.strictObject({
    state: z.literal('active'),
    commit: commitSha,
    previouslyActive: z.boolean().optional(),
    catalog: z
      .strictObject({ files: filesSchema, digests: z.strictObject({ de: digestHex, en: digestHex }) })
      .optional(),
  }),
])

function readToken() {
  const value = process.env.UI_COPY_PRODUCTION_READ_TOKEN
  return value && value.length >= 32 && /^\S+$/.test(value) ? value : null
}

async function publishedState(req: PayloadRequest) {
  if (!isProductionCopyRuntime()) return privateResponse(404)
  const token = readToken()
  const presented = req.headers.get('authorization')?.match(/^CopyRead (\S+)$/)?.[1]
  if (!token || !presented) return privateResponse(403)
  const provided = Buffer.from(presented)
  const expected = Buffer.from(token)
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return privateResponse(403)

  const input = lookup.safeParse(await req.json?.().catch(() => undefined))
  if (!input.success) return privateResponse(400)
  if (!runtimeCopyEnabled()) return privateResponse(200, { state: 'disabled' })
  try {
    const commit = await activeUiCopyCommit(req.payload, req)
    if (!commit) return privateResponse(200, { state: 'uninitialized' })
    const { historicalCommit, catalogCommit } = input.data
    if (catalogCommit && catalogCommit !== commit) return privateResponse(409)
    const previouslyActive = historicalCommit ? await wasCopyActive(req, historicalCommit) : undefined
    const files = catalogCommit && filesSchema.parse(await readApprovedCatalogFiles(commit))
    if (files && (await activeUiCopyCommit(req.payload, req)) !== commit) return privateResponse(409)
    const catalog = files ? { files, digests: catalogDigests(files) } : undefined
    return privateResponse(200, { state: 'active', commit, previouslyActive, catalog })
  } catch {
    return privateResponse(503)
  }
}

export const uiCopyPublishedState: Endpoint = { path, method: 'post', handler: publishedState }

export async function readProductionCopy(input: z.infer<typeof lookup> = {}) {
  const token = readToken()
  if (!token) return { state: 'unavailable', configured: Boolean(process.env.UI_COPY_PRODUCTION_READ_TOKEN) } as const
  try {
    const response = await fetch(productionUrl, {
      method: 'POST',
      headers: { authorization: 'CopyRead ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    })
    if (response.status === 409) return { state: 'changed' } as const
    if (!response.ok) throw new Error('Production Copy state is unavailable')
    const state = remoteState.parse(await response.json())
    if (state.state !== 'active') return state
    const { commit, catalog } = state
    if (input.catalogCommit) {
      if (commit !== input.catalogCommit || !catalog) return { state: 'changed' } as const
      const digests = catalogDigests(catalog.files)
      if (digests.de !== catalog.digests.de || digests.en !== catalog.digests.en) {
        throw new Error('Invalid Production Copy catalog bytes')
      }
    }
    return state
  } catch {
    return { state: 'unavailable', configured: true } as const
  }
}
