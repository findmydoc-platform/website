import { firstPayloadErrorMessage } from '../firstPayloadErrorMessage'

export type ReviewDecision = { outcome: 'approved' } | { outcome: 'rejected'; reason: string }

type DecisionRequest = ReviewDecision & { apiURL: string; applicationRevision: string }

export async function submitOnboardingDecision(input: DecisionRequest): Promise<void> {
  const decisionURL = new URL(input.apiURL, window.location.origin)
  decisionURL.pathname += '/onboarding-decision'
  const response = await fetch(decisionURL, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      outcome: input.outcome,
      applicationRevision: input.applicationRevision,
      ...(input.outcome === 'rejected' ? { reason: input.reason } : {}),
    }),
  })
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => undefined)
    throw new Error(firstPayloadErrorMessage(result) ?? 'Reload the application and try the decision again.')
  }
}
