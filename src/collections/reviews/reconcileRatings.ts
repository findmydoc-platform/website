import type { PayloadHandler, PayloadRequest } from 'payload'
import { z } from 'zod'
import { runReviewCommandTransaction } from './commandTransaction'
import { prepareClinicNotificationCapture } from '@/features/clinicNotifications/capture'
import { flushRatingRefresh, pendingRatingRefresh, stageRatingRefresh } from './ratingRefresh'
import { ratingBatchSize, ratingCollections, readRatingDifferences, writeRatingDifference } from './ratings'
import { isPlatformAdmin } from '@/access/isPlatformAdmin'
import { getServerSideURL } from '@/utilities/getURL'

const inputSchema = z.strictObject({
  collection: z.enum(ratingCollections),
  mode: z.enum(['dry-run', 'apply']).default('dry-run'),
  afterId: z.int().nonnegative().max(2147483647).default(0),
  batchSize: z.int().min(1).max(ratingBatchSize).default(10),
})

function respond(status: number, body: unknown) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie, Origin' },
  })
}

function trustedOrigin(req: PayloadRequest) {
  try {
    const configured = new URL(req.payload.config.serverURL || getServerSideURL())
    const local =
      process.env.NODE_ENV !== 'production' && configured.protocol === 'http:' && configured.hostname === 'localhost'
    return (
      (configured.protocol === 'https:' || local) &&
      !configured.username &&
      !configured.password &&
      req.headers.get('origin') === configured.origin &&
      req.url &&
      new URL(req.url).origin === configured.origin
    )
  } catch {
    return false
  }
}

export const reconcileRatings: PayloadHandler = async (req) => {
  if (!trustedOrigin(req) || !(await isPlatformAdmin({ req }))) return respond(403, { error: 'FORBIDDEN' })
  if (
    req.method !== 'POST' ||
    req.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json' ||
    !req.url ||
    new URL(req.url).search
  )
    return respond(400, { error: 'INVALID_INPUT' })
  const input = await readInput(req)
  if (input instanceof Response) return input
  const { afterId, batchSize, collection, mode } = input
  if (req.transactionID != null || req.context.skipHooks || req.context.disableRevalidate) {
    return respond(409, { error: 'INVALID_CONTEXT' })
  }

  const checkpoint = { collection, batchSize, afterId }
  const parentContext = req.context
  try {
    if (mode === 'apply') {
      const pending = await pendingRatingRefresh(req)
      if (pending) await flushRatingRefresh(req, pending)
    }
    const result = await runReviewCommandTransaction(req, async () => {
      if (!(await isPlatformAdmin({ req }))) return null
      const candidates = await req.payload.find({
        collection,
        depth: 0,
        trash: true,
        overrideAccess: true,
        req,
        limit: batchSize + 1,
        sort: 'id',
        pagination: false,
        where: { id: { greater_than: afterId } },
        select: { id: true, averageRating: true },
      })
      const targets = candidates.docs.slice(0, batchSize)
      const differences = await readRatingDifferences(
        req,
        targets.map(({ id, averageRating }) => ({ collection, id, averageRating })),
      )
      const nextAfterId = candidates.docs.length > batchSize ? targets.at(-1)!.id : null
      const changed = []
      if (mode === 'apply' && differences.length) {
        await prepareClinicNotificationCapture(req)
        for (const difference of differences) changed.push(await writeRatingDifference(req, difference))
      }
      const pending = await stageRatingRefresh(
        req,
        collection,
        changed.filter(({ deletedAt }) => !deletedAt),
      )
      return {
        report: { collection, mode, nextAfterId, checked: targets.length, written: changed.length, differences },
        pending,
      }
    })
    if (!result) return respond(403, { error: 'FORBIDDEN' })
    if (result.pending) await flushRatingRefresh(req, result.pending)
    return respond(200, result.report)
  } catch {
    return respond(503, { error: 'RECONCILIATION_INCOMPLETE', checkpoint })
  } finally {
    req.context = parentContext
  }
}

async function readInput(req: PayloadRequest) {
  const invalid = () => respond(400, { error: 'INVALID_INPUT' })
  if (!req.body || req.body.locked) return invalid()
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > 2048) {
        await reader.cancel().catch(() => undefined)
        return respond(413, { error: 'INPUT_TOO_LARGE' })
      }
      chunks.push(chunk.value)
    }
    const value = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
    const parsed = inputSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : invalid()
  } catch {
    return invalid()
  } finally {
    reader.releaseLock()
  }
}
