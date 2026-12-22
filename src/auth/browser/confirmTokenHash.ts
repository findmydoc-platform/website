import { tokenHashDestinations, type TokenHashFlow } from '@/auth/utilities/tokenHashDestinations'
import { isObject } from '@/utilities/deepMerge'

export async function confirmTokenHash(type: TokenHashFlow): Promise<'confirmed' | 'retry'> {
  try {
    const response = await fetch('/api/auth/callback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      redirect: 'error',
    })
    if (!response.ok) return 'retry'

    const body: unknown = await response.json()
    return isObject(body) && body.redirectTo === tokenHashDestinations[type] ? 'confirmed' : 'retry'
  } catch {
    return 'retry'
  }
}
