import { getCurrentIsoTimestampString } from '@/utilities/timestamps'

export function beforeChangePublishedAt(options?: {
  statusKey?: string
  publishedAtKey?: string
  publishedValue?: string
}) {
  const { statusKey = 'status', publishedAtKey = 'publishedAt', publishedValue = 'published' } = options || {}
  return async ({
    data,
    originalDoc,
    context,
  }: {
    data: Record<string, unknown>
    originalDoc?: Record<string, unknown>
    context?: Record<string, unknown>
  }) => {
    const draft: Record<string, unknown> = { ...(data || {}) }
    const nextStatus = draft?.[statusKey] ?? originalDoc?.[statusKey] ?? 'draft'
    draft[statusKey] = nextStatus
    const previousStatus = originalDoc?.[statusKey] ?? 'draft'
    const previousPublishedAt = originalDoc?.[publishedAtKey]
    const incomingPublishedAt = draft[publishedAtKey]
    const hasIncomingPublishedAt =
      incomingPublishedAt !== undefined && incomingPublishedAt !== null && incomingPublishedAt !== ''
    const hasPreviousPublishedAt =
      previousPublishedAt !== undefined && previousPublishedAt !== null && previousPublishedAt !== ''

    if (context?.resetSeedPublishedAt === true && nextStatus !== publishedValue) {
      draft[publishedAtKey] = null
      return draft
    }

    if (nextStatus === publishedValue && previousStatus !== publishedValue) {
      if (hasIncomingPublishedAt) {
        draft[publishedAtKey] = incomingPublishedAt
      } else if (hasPreviousPublishedAt) {
        draft[publishedAtKey] = previousPublishedAt
      } else {
        draft[publishedAtKey] = getCurrentIsoTimestampString()
      }
    } else if (nextStatus !== publishedValue && previousStatus === publishedValue) {
      if (!hasIncomingPublishedAt && hasPreviousPublishedAt) {
        draft[publishedAtKey] = previousPublishedAt
      }
    } else if (!hasIncomingPublishedAt && hasPreviousPublishedAt) {
      draft[publishedAtKey] = previousPublishedAt
    }
    return draft
  }
}
