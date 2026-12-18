import type { CollectionBeforeChangeHook } from 'payload'
import type { Post } from '@/payload-types'

export const mcpPostDraftTransactionKey = 'mcpPostDraftTransactionID'

export const requireMcpPostDraftTransaction: CollectionBeforeChangeHook<Post> = ({ context, req }) => {
  const transactionID = context[mcpPostDraftTransactionKey]
  if (transactionID !== undefined && req.transactionID !== transactionID) {
    throw new Error('The MCP Post draft request lost its transaction.')
  }
}
