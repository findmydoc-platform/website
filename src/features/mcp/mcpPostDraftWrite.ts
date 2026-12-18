import type { PayloadRequest } from 'payload'
import { mcpPostDraftTransactionKey } from '@/collections/Posts/mcpDraftWriteContext'
import type { Post } from '@/payload-types'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { McpTaskError } from './taskTools'

function isSerializationConflict(error: unknown): boolean {
  const visited = new Set<object>()
  let current = error
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current)
    const { code, cause, sqlState, sqlstate } = current as Record<string, unknown>
    if ([code, sqlState, sqlstate].some((state) => state === '40001' || state === '40P01')) return true
    current = cause
  }
  return false
}

export async function runMcpPostDraftWrite<T>(
  req: PayloadRequest,
  { id, locale, draft }: { id: number; locale: ContentLocale; draft: boolean },
  command: (update: (data: Partial<Post>) => Promise<Post>) => Promise<T>,
): Promise<T> {
  if (req.transactionID !== undefined) throw new McpTaskError('unavailable')
  const { db } = req.payload
  const callerContext = req.context
  const transactionID = await db.beginTransaction({
    accessMode: 'read write',
    isolationLevel: 'serializable',
  })
  if (transactionID == null) throw new McpTaskError('unavailable')

  // Payload removes the transaction ID from the shared request when a nested operation aborts.
  const assertOwned = () => {
    if (req.transactionID !== transactionID) throw new McpTaskError('write_indeterminate')
  }

  req.transactionID = transactionID
  req.context = { ...callerContext }
  let committing = false
  try {
    const result = await command(async (data) => {
      assertOwned()
      req.context[mcpPostDraftTransactionKey] = transactionID
      const post = await req.payload.update({
        collection: 'posts',
        id,
        locale,
        data,
        draft,
        ...(draft ? {} : { publishSpecificLocale: locale, publishAllLocales: false }),
        depth: 0,
        fallbackLocale: false,
        overrideAccess: false,
        overrideLock: false,
        req,
      })
      assertOwned()
      // Native version cleanup can catch a SQL error and leave PostgreSQL's transaction aborted.
      // Issue a real Local API read before trusting an acknowledgment from commit.
      try {
        await req.payload.findByID({
          collection: 'posts',
          id,
          locale,
          draft,
          depth: 0,
          fallbackLocale: false,
          overrideAccess: false,
          req,
          select: { title: true },
        })
      } catch (error) {
        if (isSerializationConflict(error)) throw new McpTaskError('conflict')
        throw new McpTaskError('write_indeterminate')
      }
      assertOwned()
      return post
    })
    assertOwned()
    committing = true
    await db.commitTransaction(transactionID)
    return result
  } catch (error) {
    try {
      await db.rollbackTransaction(transactionID)
    } catch {
      throw new McpTaskError('write_indeterminate')
    }
    if (isSerializationConflict(error)) throw new McpTaskError('conflict')
    if (committing) throw new McpTaskError('write_indeterminate')
    throw error
  } finally {
    req.context = callerContext
    if (req.transactionID === transactionID) delete req.transactionID
  }
}
