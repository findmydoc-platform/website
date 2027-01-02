export function beforeChangeImmutableField(options: { field: string; message?: string; backfill?: boolean }) {
  const { field, message, backfill = true } = options
  return async ({
    data,
    originalDoc,
    operation,
  }: {
    data: Record<string, unknown>
    originalDoc?: Record<string, unknown>
    operation: 'create' | 'update'
  }) => {
    const draft: Record<string, unknown> = { ...(data || {}) }
    const incoming = typeof draft?.[field] === 'string' ? draft[field] : null
    const existing = typeof originalDoc?.[field] === 'string' ? originalDoc[field] : null

    if (operation === 'update' && existing && incoming && incoming !== existing) {
      throw new Error(message ?? `${field} cannot be changed once set`)
    }

    if (!incoming && existing && backfill) {
      draft[field] = existing
    }
    return draft
  }
}
