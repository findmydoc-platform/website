export class FormSubmissionError extends Error {
  status: number
  lang?: string

  constructor(message: string, status: number, lang?: string) {
    super(message)
    this.name = 'FormSubmissionError'
    this.status = status
    this.lang = lang
  }
}

type SameOriginRequestContext = {
  headers: {
    authorization?: string
    cookie?: string
    'x-vercel-trusted-oidc-idp-token'?: string
  }
  origin: string
}

export async function submitFormData({
  formId,
  requestContext,
  values,
}: {
  formId: string
  requestContext?: SameOriginRequestContext
  values: Record<string, unknown>
}) {
  const submissionData = Object.entries(values).map(([field, value]) => ({
    field,
    value: value == null ? '' : String(value),
  }))

  const serverUrl = (process.env.NEXT_PUBLIC_SERVER_URL || '').replace(/\/+$/, '')
  const requestUrl = requestContext
    ? new URL('/api/form-submissions', requestContext.origin).toString()
    : `${serverUrl}/api/form-submissions`
  const requestHeaders: Record<string, string> = { 'Content-Type': 'application/json' }
  if (requestContext?.headers.authorization) requestHeaders.Authorization = requestContext.headers.authorization
  if (requestContext?.headers.cookie) requestHeaders.Cookie = requestContext.headers.cookie

  const deploymentToken = requestContext?.headers['x-vercel-trusted-oidc-idp-token']
  if (deploymentToken) requestHeaders['x-vercel-trusted-oidc-idp-token'] = deploymentToken

  const res = await fetch(requestUrl, {
    ...(requestContext ? { redirect: 'error' as const } : {}),
    method: 'POST',
    headers: requestHeaders,
    body: JSON.stringify({
      form: formId,
      submissionData,
    }),
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    const errorMessage =
      (typeof errorData.error === 'string' && errorData.error) ||
      (typeof errorData.message === 'string' && errorData.message)

    if (errorMessage) throw new FormSubmissionError(errorMessage, res.status)
    throw new FormSubmissionError(`Form submission failed: ${res.status}`, res.status, 'en')
  }

  return res.json()
}
