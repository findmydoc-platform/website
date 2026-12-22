import { firstPayloadErrorMessage } from '../firstPayloadErrorMessage'

type GroupMovementRequest = { apiURL: string; fromGroupId: number; toGroupId: number | null }

export async function submitGroupMovement({ apiURL, fromGroupId, toGroupId }: GroupMovementRequest): Promise<void> {
  const response = await fetch(`${apiURL}/group-membership`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromGroupId, toGroupId }),
  })
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => undefined)
    throw new Error(
      firstPayloadErrorMessage(result) ?? 'The clinic could not be moved. Reload and check its current group.',
    )
  }
}
