import { preparationPageSchema, preparationReceiptSchema, type PreparationReceipt } from './responses'

export async function readPreparations(
  signal?: AbortSignal,
  accepts: (items: PreparationReceipt[]) => boolean = () => true,
): Promise<PreparationReceipt[]> {
  let latest: PreparationReceipt[] = []
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise<void>((resolve) => setTimeout(resolve, attempt * 1000))
    signal?.throwIfAborted()
    try {
      const items: PreparationReceipt[] = []
      let cursor: number | null = null
      do {
        const response = await fetch(`/api/patient/inquiry-preparations${cursor ? `?cursor=${cursor}` : ''}`, {
          cache: 'no-store',
          signal,
        })
        if (!response.ok) throw new Error('Could not read inquiry preparations.')
        const page = preparationPageSchema.parse(await response.json())
        if (cursor !== null && page.nextCursor !== null && page.nextCursor <= cursor)
          throw new Error('Inquiry preparation cursor did not advance.')
        items.push(...page.preparations)
        cursor = page.nextCursor
      } while (cursor)
      if (new Set(items.map((item) => item.reference)).size !== items.length)
        throw new Error('Duplicate inquiry preparation reference.')
      latest = items
      if (accepts(items)) return items
    } catch (error) {
      if (signal?.aborted || attempt === 2) throw error
    }
  }
  return latest
}

export async function submitPreparation({
  reference,
  retry,
  attemptKey,
  hold,
}: {
  reference: string
  retry: boolean
  attemptKey: string
  hold: boolean
}): Promise<PreparationReceipt> {
  const response = await fetch('/api/patient/inquiry-preparations/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reference, retry, attemptKey, ...(hold ? { hold: true } : {}) }),
  })
  if (!response.ok) throw new Error('Submission outcome needs reconciliation.')
  const result = preparationReceiptSchema.parse(await response.json())
  if (result.reference !== reference || (result.status === 'selection-invalid' && result.attemptKey !== attemptKey))
    throw new Error('Submission outcome needs reconciliation.')
  return result
}
