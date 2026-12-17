import type { PayloadRequest } from 'payload'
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

export async function runMcpSerializableWrite<T>(req: PayloadRequest, command: () => Promise<T>): Promise<T> {
  if (req.transactionID !== undefined) throw new McpTaskError('unavailable')
  const callerContext = req.context
  const transactionID = await req.payload.db.beginTransaction({
    accessMode: 'read write',
    isolationLevel: 'serializable',
  })
  if (transactionID == null) throw new McpTaskError('unavailable')

  req.transactionID = transactionID
  req.context = { ...callerContext }
  try {
    const result = await command()
    const { sessions } = req.payload.db
    if ((await req.transactionID) !== transactionID || !sessions || !Object.hasOwn(sessions, transactionID)) {
      throw new McpTaskError('write_indeterminate')
    }
    await req.payload.db.commitTransaction(transactionID)
    return result
  } catch (error) {
    await req.payload.db.rollbackTransaction(transactionID)
    if (isSerializationConflict(error)) throw new McpTaskError('conflict')
    throw error
  } finally {
    req.context = callerContext
    if ((await req.transactionID) === transactionID) delete req.transactionID
  }
}
