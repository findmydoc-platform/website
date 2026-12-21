import { isObject } from '@/utilities/deepMerge'
import type { ClinicReviewPage, LoadClinicReviews } from './contracts'

export const loadClinicReviews =
  (profilePath: string): LoadClinicReviews =>
  async (request, signal) => {
    const response = await fetch(`${profilePath}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
      cache: 'no-store',
    })
    if (!response.ok) throw new Error('Review directory unavailable.')
    const data: unknown = await response.json()
    if (
      !isObject(data) ||
      !Array.isArray(data.items) ||
      !Number.isSafeInteger(data.page) ||
      !Number.isSafeInteger(data.totalCount)
    ) {
      throw new Error('Invalid review page.')
    }
    return data as ClinicReviewPage
  }
