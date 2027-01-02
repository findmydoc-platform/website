import type { Payload } from 'payload'
import { vi } from 'vitest'

export async function overlapTreatmentPriceChanges<Result>(
  payload: Payload,
  treatmentId: number,
  first: () => Promise<Result>,
  second: () => Promise<Result>,
) {
  let startSecond!: () => void
  let releaseFirst!: () => void
  const firstRead = new Promise<void>((resolve) => {
    startSecond = resolve
  })
  const secondAtTreatment = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  let paused = false
  let overlapped = false
  const resume = () => {
    overlapped = true
    releaseFirst()
  }
  const read = payload.find.bind(payload)
  const probe = vi.spyOn(payload, 'find').mockImplementation((async (options: Parameters<typeof payload.find>[0]) => {
    const result = await read(options)
    const key = options.where?.key
    if (
      paused &&
      options.collection === 'clinicNotificationControls' &&
      key &&
      !Array.isArray(key) &&
      key.equals === 'notification-authorization:treatment:' + treatmentId
    ) {
      resume()
    }
    const and = options.where?.and
    if (
      options.collection === 'clinictreatments' &&
      Array.isArray(and) &&
      and.some(({ treatment }) => treatment && !Array.isArray(treatment) && treatment.equals === treatmentId) &&
      and.some(({ active }) => active && !Array.isArray(active) && active.equals === true)
    ) {
      if (paused) resume()
      else {
        paused = true
        startSecond()
        await secondAtTreatment
        paused = false
      }
    }
    return result
  }) as typeof payload.find)
  const writes: Promise<Result>[] = []
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const firstWrite = first()
    writes.push(firstWrite)
    await Promise.race([
      firstRead,
      firstWrite.then(() => {
        throw new Error('Expected the first change to read the active offers')
      }),
    ])
    timeout = setTimeout(releaseFirst, 10_000)
    const secondWrite = second().finally(releaseFirst)
    writes.push(secondWrite)
    const results = await Promise.all([firstWrite, secondWrite] as const)
    if (!overlapped) throw new Error('Expected the second change to reach the same treatment before the first commit')
    return results
  } finally {
    clearTimeout(timeout)
    releaseFirst()
    await Promise.allSettled(writes)
    probe.mockRestore()
  }
}
