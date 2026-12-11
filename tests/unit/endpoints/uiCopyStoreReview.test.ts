import { randomUUID } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { afterEach, expect, it, vi } from 'vitest'

import { storeUiCopyReview } from '@/endpoints/uiCopyStoreReview'
import { candidate, stubWorkflowIssuer, workflowHeaders } from '../../fixtures/uiCopyPreview'
import { previewStorage } from '../../fixtures/uiCopyStorage'

const pin = 'b'.repeat(40)
function stubReviewWorkflow() {
  vi.stubEnv('UI_COPY_REVIEW_WORKFLOW_SHA', pin)
  vi.stubEnv('UI_COPY_REVIEW_ACTOR_ID', '77')
}
function reviewHeaders(
  input: ReturnType<typeof candidate> & { draft: string; pull: number },
  claims: Record<string, unknown> = {},
) {
  return workflowHeaders(
    input,
    {
      workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/prepare-website-review.yml@refs/heads/main',
      job_workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/store-website-review.yml@' + pin,
      job_workflow_sha: pin,
      actor_id: '77',
      ...claims,
    },
    undefined,
    'findmydoc:ui-copy:store-review:',
  )
}
const find = vi.fn(async () => ({ docs: [] }))
const submitReview = (body: ReturnType<typeof candidate> & { draft: string; pull: number }, headers: HeadersInit) =>
  storeUiCopyReview({
    headers: new Headers(headers),
    json: () => Promise.resolve(body),
    payload: { find },
  } as unknown as PayloadRequest)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  find.mockClear()
})

it('accepts review submissions only from the pinned CI job with the exact request, then requires a prepared handoff', async () => {
  await stubWorkflowIssuer()
  const storage = await previewStorage()
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('VERCEL_ENV', 'preview')
  stubReviewWorkflow()
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_TOKEN', randomUUID())
  const review = { draft: 'f5372bc6-afcc-48ce-afd5-c5272a45a30c', pull: 13, ...candidate() }
  try {
    expect(
      (await submitReview(review, { authorization: 'Bearer ' + process.env.UI_COPY_EDITOR_SERVICE_TOKEN })).status,
    ).toBe(403)
    expect((await submitReview({ ...review, pull: 14 }, await reviewHeaders(review))).status).toBe(403)
    for (const claims of [
      { job_workflow_sha: 'c'.repeat(40) },
      { job_workflow_ref: undefined },
      { actor_id: '76' },
      { workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/another.yml@refs/heads/main' },
      { event_name: 'push' },
      { repository_id: '181' },
      { repository_owner_id: '123' },
    ]) {
      expect((await submitReview(review, await reviewHeaders(review, claims))).status).toBe(403)
    }
    expect(find).not.toHaveBeenCalled()
    expect((await submitReview(review, await reviewHeaders(review))).status).toBe(409)
    expect(find).toHaveBeenCalledOnce()
    expect(storage.requests).toEqual([])
  } finally {
    await storage.close()
  }
})
