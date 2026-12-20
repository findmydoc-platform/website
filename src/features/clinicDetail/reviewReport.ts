import { isObject } from '@/utilities/deepMerge'

export type ReviewReportResult = 'received' | 'reauthenticate' | 'unavailable' | 'invalid' | 'rateLimited' | 'failed'

export type ReportReview = (reviewId: string, reason: string) => Promise<ReviewReportResult>

export const reportClinicReview: ReportReview = async (reviewId, reason) => {
  try {
    const response = await fetch(`/api/reviews/${encodeURIComponent(reviewId)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    })

    if (response.status === 401 || response.status === 403) return 'reauthenticate'
    if (response.status === 404) return 'unavailable'
    if (response.status === 400) return 'invalid'
    if (response.status === 429) return 'rateLimited'
    if (!response.ok) return 'failed'

    const receipt: unknown = await response.json()
    if (!isObject(receipt) || !isObject(receipt.data)) return 'failed'
    return receipt.data.status === 'received' ? 'received' : 'failed'
  } catch {
    return 'failed'
  }
}
