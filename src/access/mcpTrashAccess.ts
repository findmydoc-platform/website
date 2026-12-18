import { APIError, type CollectionBeforeOperationHook, type CollectionSlug } from 'payload'

export const guardMcpTrash: CollectionBeforeOperationHook<CollectionSlug> = ({ args, operation, req }) => {
  if (req.payloadAPI === 'MCP' && operation === 'update') {
    const { data } = args as { data?: unknown }
    if (data && typeof data === 'object' && Object.hasOwn(data, 'deletedAt')) {
      throw new APIError('MCP cannot change deletion state.', 403)
    }
  }
  return args
}

export const guardMcpClinicGallery: CollectionBeforeOperationHook<'clinics'> = ({ args, operation, req }) => {
  if (req.payloadAPI !== 'MCP' || (operation !== 'create' && operation !== 'update')) return args
  const input = args as unknown as { data?: unknown; overrideAccess?: boolean }
  if (
    !input.overrideAccess &&
    input.data &&
    typeof input.data === 'object' &&
    Object.hasOwn(input.data, 'profileGallery')
  ) {
    throw new APIError('Use the clinic gallery tools to change profile images.', 403)
  }
  return args
}
