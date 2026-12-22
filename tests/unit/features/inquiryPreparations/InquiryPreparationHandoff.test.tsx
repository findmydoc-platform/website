import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useInquiryPreparationHandoff } from '@/features/inquiryPreparations/InquiryPreparationHandoff.client'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'
import { InquiryCopyProvider } from '@/features/uiCopy/InquiryCopyProvider.client'
import { patientInquiryStoryMessages } from '@/stories/fixtures/patientInquiryCopy'

const saved = {
  reference: '730dc63f-2998-47b6-bf13-350cf0e87494',
  authorizedAt: '2026-11-15T12:00:00.000Z',
  expiresAt: '2026-11-16T12:00:00.000Z',
  status: 'saved-not-sent',
  clinicName: 'Sample Clinic',
} satisfies PreparationReceipt

const submitted = {
  reference: saved.reference,
  authorizedAt: saved.authorizedAt,
  expiresAt: saved.expiresAt,
  status: 'submitted',
  firstAttemptAt: '2026-11-15T12:01:00.000Z',
  attemptKey: '9c62f249-6343-4f4b-9eb3-6807b9d6cb1b',
  inquiryId: '23',
} satisfies PreparationReceipt

const failed = {
  ...saved,
  firstAttemptAt: submitted.firstAttemptAt,
  attemptKey: submitted.attemptKey,
  status: 'try-again',
} satisfies PreparationReceipt

const request = vi.fn<typeof fetch>()
const preparationsUrl = '/api/patient/inquiry-preparations'
const otherReference = 'fd02ac7d-abad-4aca-877e-092afc51a33a'

function renderHandoff() {
  const initialItems = [saved]
  return renderHook(() => useInquiryPreparationHandoff({ initialItems, locale: 'en' }), {
    wrapper: ({ children }) => (
      <InquiryCopyProvider locale="en" messages={patientInquiryStoryMessages.en}>
        {children}
      </InquiryCopyProvider>
    ),
  })
}

async function openInbox() {
  const { result } = renderHandoff()
  await act(async () => {
    result.current.reconcileInitialPreparations(document.createElement('div'))
    await vi.runAllTimersAsync()
  })
  return result
}

describe('inquiry preparation handoff', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-15T12:01:00.000Z'))
    vi.stubGlobal('fetch', request.mockReset())
  })

  afterEach(() => {
    cleanup()
    window.sessionStorage.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps the attempt marker if field rejection did not settle on the server', async () => {
    request
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ field: 'pair' }, { status: 400 }))
      .mockImplementation(async () =>
        Response.json({ preparations: [{ ...saved, status: 'outcome-unknown' }], nextCursor: null }),
      )
    const result = await openInbox()
    expect(result.current.unknown).toEqual([saved.reference])
    expect(window.sessionStorage.length).toBe(1)
  })

  it('holds a stale preparation for explicit retry without submitting it', async () => {
    const invalid = { ...saved, status: 'selection-invalid', field: 'pair' }
    request
      .mockResolvedValueOnce(Response.json({ preparations: [invalid], nextCursor: null }))
      .mockImplementationOnce(async (_, init) =>
        Response.json({
          ...invalid,
          firstAttemptAt: submitted.firstAttemptAt,
          attemptKey: JSON.parse(String(init?.body)).attemptKey,
        }),
      )
    const result = await openInbox()
    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toMatchObject({
      reference: saved.reference,
      hold: true,
      retry: false,
    })
    expect(result.current.items[0]?.firstAttemptAt).toBeTruthy()
  })

  it('keeps a conflicted hold pending across inbox visits even if the selection becomes available', async () => {
    const invalid = { ...saved, status: 'selection-invalid', field: 'pair' }
    request
      .mockResolvedValueOnce(Response.json({ preparations: [invalid], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ error: 'Conflict' }, { status: 409 }))
      .mockImplementation(async () => Response.json({ preparations: [saved], nextCursor: null }))

    const first = await openInbox()
    expect(first.current.unknown).toEqual([saved.reference])
    cleanup()
    const reopened = await openInbox()
    expect(reopened.current.unknown).toEqual([saved.reference])
    const posts = request.mock.calls.filter(([, options]) => options?.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toMatchObject({ hold: true, retry: false })
  })

  it('reconciles an invalid selection between resume and automatic submission without a retry', async () => {
    const invalid = { ...saved, status: 'selection-invalid', field: 'pair' }
    request
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ field: 'pair' }, { status: 400 }))
      .mockImplementationOnce(async () =>
        Response.json({
          preparations: [
            {
              ...invalid,
              firstAttemptAt: submitted.firstAttemptAt,
              attemptKey: JSON.parse(String(request.mock.calls[1]?.[1]?.body)).attemptKey,
            },
          ],
          nextCursor: null,
        }),
      )
    const result = await openInbox()
    expect(request).toHaveBeenCalledTimes(3)
    expect(result.current.items).toMatchObject([invalid])
    expect(result.current.unknown).toEqual([])
    expect(result.current.loading).toEqual([])
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
  })

  it.each([
    ['numeric ID', { ...submitted, inquiryId: 23 }],
    ['blank ID', { ...submitted, inquiryId: '  ' }],
    ['missing ID', { ...submitted, inquiryId: undefined }],
    ['different reference', { ...submitted, reference: otherReference }],
    ['selection from an earlier attempt', { ...failed, status: 'selection-invalid', field: 'pair' }],
    ['unknown status', { ...submitted, status: 'sent' }],
    ['retry without an attempt key', { ...saved, status: 'try-again', firstAttemptAt: submitted.firstAttemptAt }],
  ])('leaves the submission unresolved until a status read confirms it (%s)', async (_, receipt) => {
    request
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockResolvedValueOnce(Response.json(receipt))
      .mockImplementation(async () => Response.json({ preparations: [saved], nextCursor: null }))

    const result = await openInbox()

    expect(result.current.unknown).toEqual([saved.reference])
    expect(result.current.announcement).toBe('')
    expect(result.current.loading).toEqual([])

    request.mockResolvedValueOnce(Response.json({ preparations: [submitted], nextCursor: null }))
    await act(() => result.current.refresh())
    expect(result.current.items).toMatchObject([{ status: 'submitted', inquiryId: '23' }])
    expect(result.current.unknown).toEqual([])
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
  })

  it.each([
    [
      'invalid receipt',
      { preparations: [submitted, { ...saved, reference: otherReference, expiresAt: 'invalid' }], nextCursor: null },
    ],
    ['non-array list', { preparations: 'invalid', nextCursor: null }],
    [
      'saved receipt with an attempt key',
      { preparations: [{ ...saved, attemptKey: submitted.attemptKey }], nextCursor: null },
    ],
    ['invalid optional field', { preparations: [{ ...submitted, clinicName: 42 }], nextCursor: null }],
    ['missing cursor', { preparations: [submitted] }],
    ['zero cursor', { preparations: [submitted], nextCursor: 0 }],
    ['string cursor', { preparations: [submitted], nextCursor: '12' }],
    ['fractional cursor', { preparations: [submitted], nextCursor: 1.5 }],
  ])('discards the whole page and keeps the initial preparation (%s)', async (_, page) => {
    request.mockImplementation(async (url) =>
      Response.json(String(url).includes('?') ? { preparations: [], nextCursor: null } : page),
    )

    const result = await openInbox()

    expect(result.current.error).toBeTruthy()
    expect(result.current.items).toEqual([saved])
    expect(result.current.loading).toEqual([])
    expect(result.current.announcement).toBe('')
    expect(request.mock.calls.every(([url]) => url === preparationsUrl)).toBe(true)
  })

  it.each([12, 9])('restarts the read if cursor 12 does not advance to a new page (%i)', async (nextCursor) => {
    request
      .mockResolvedValueOnce(Response.json({ preparations: [submitted], nextCursor: 12 }))
      .mockResolvedValueOnce(Response.json({ preparations: [], nextCursor }))
      .mockResolvedValueOnce(Response.json({ preparations: [], nextCursor: null }))

    const result = await openInbox()

    expect(request.mock.calls.map(([url]) => url)).toEqual([
      preparationsUrl,
      preparationsUrl + '?cursor=12',
      preparationsUrl,
    ])
    expect(result.current.items).toEqual([])
    expect(result.current.error).toBeUndefined()
    expect(result.current.announcement).toBe('')
  })

  it('submits a saved preparation exactly once after following an empty page', async () => {
    request
      .mockResolvedValueOnce(Response.json({ preparations: [], nextCursor: 25 }))
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockResolvedValueOnce(Response.json(submitted))

    const result = await openInbox()

    expect(request.mock.calls.map(([url]) => url)).toEqual([
      preparationsUrl,
      preparationsUrl + '?cursor=25',
      preparationsUrl + '/submit',
    ])
    expect(request.mock.calls.slice(0, 2).map(([, options]) => options?.cache)).toEqual(['no-store', 'no-store'])
    expect(result.current.items).toMatchObject([{ status: 'submitted', inquiryId: '23' }])
    expect(result.current.announcement).toContain(saved.clinicName)
    expect(result.current.unknown).toEqual([])
  })

  it('retries only the status read after a failed submission and accepts a later receipt for that attempt', async () => {
    const start = Date.now()
    const reads: number[] = []
    request
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockResolvedValueOnce(Response.json(submitted, { status: 503 }))
      .mockImplementation(async () => {
        reads.push(Date.now() - start)
        return Response.json({ preparations: [submitted], nextCursor: null }, { status: 503 })
      })

    const result = await openInbox()

    expect(reads).toEqual([0, 1000, 3000])
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
    expect(result.current.unknown).toEqual([saved.reference])
    expect(result.current.loading).toEqual([])
    expect(result.current.announcement).toBe('')

    const submission = JSON.parse(String(request.mock.calls[1]?.[1]?.body))
    expect(submission).toMatchObject({ reference: saved.reference, retry: false })
    expect(submission).not.toHaveProperty('hold')
    const receipt = { ...failed, attemptKey: submission.attemptKey }
    request.mockResolvedValueOnce(Response.json({ preparations: [receipt], nextCursor: null }))
    await act(() => result.current.refresh())

    expect(result.current.items).toMatchObject([{ status: 'try-again' }])
    expect(result.current.unknown).toEqual([])
  })

  it('rejects repeated references across pages before sending either preparation', async () => {
    request.mockImplementation(async (url, options) => {
      if (options?.method === 'POST') return Response.json(submitted)
      return Response.json({ preparations: [saved], nextCursor: url === preparationsUrl ? 25 : null })
    })

    const result = await openInbox()

    expect(request.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
    expect(result.current.error).toBeTruthy()
    expect(result.current.unknown).toEqual([saved.reference])
  })

  it('keeps an uncertain submission pending when a stale choice only refers to an earlier attempt', async () => {
    const invalid = {
      ...saved,
      status: 'selection-invalid',
      field: 'pair',
      firstAttemptAt: submitted.firstAttemptAt,
      attemptKey: submitted.attemptKey,
    }
    request
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockRejectedValueOnce(new Error('Connection interrupted'))
      .mockImplementation(async () => Response.json({ preparations: [invalid], nextCursor: null }))
    const result = await openInbox()
    expect(result.current.unknown).toEqual([saved.reference])
    request.mockResolvedValueOnce(Response.json({ preparations: [submitted], nextCursor: null }))
    await act(() => result.current.refresh())
    expect(result.current.items).toMatchObject([{ status: 'submitted', inquiryId: '23' }])
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
  })

  it('only offers a manual retry once the matching attempt has settled', async () => {
    const stale = { ...failed, attemptKey: 'b6f44da6-d80e-41f3-8629-3c13be41e78d' }
    request
      .mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ ...failed, status: 'outcome-unknown' }))
      .mockResolvedValueOnce(Response.json({ preparations: [{ ...submitted, inquiryId: null }], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ preparations: [stale], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ preparations: [failed], nextCursor: null }))

    const result = await openInbox()

    expect(result.current.items).toMatchObject([failed])
    expect(result.current.unknown).toEqual([])
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)

    request.mockResolvedValueOnce(Response.json(submitted))
    await act(async () => {
      result.current.onRetry(saved.reference)
      await vi.runAllTimersAsync()
    })
    const retry = request.mock.calls.at(-1)?.[1]
    expect(retry?.method).toBe('POST')
    expect(JSON.parse(String(retry?.body))).toMatchObject({ reference: saved.reference, retry: true })
    expect(result.current.items).toMatchObject([{ status: 'submitted', inquiryId: '23' }])
  })

  it('aborts a pending page read when the inbox closes without retrying or sending', async () => {
    request.mockResolvedValueOnce(Response.json({ preparations: [saved], nextCursor: 25 })).mockImplementationOnce(
      (_, options) =>
        new Promise((_, reject) => {
          options?.signal?.addEventListener('abort', () => reject(options.signal?.reason))
        }),
    )
    const { result } = renderHandoff()

    await act(async () => {
      const close = result.current.reconcileInitialPreparations(document.createElement('div'))
      await vi.advanceTimersByTimeAsync(0)
      close?.()
      await vi.runAllTimersAsync()
    })

    expect(request.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
    expect(request).toHaveBeenCalledTimes(2)
    expect(result.current.error).toBeUndefined()
  })
})
