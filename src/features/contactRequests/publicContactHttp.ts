import { maximumContactRequestBytes } from './publicContactSubmission'

export class PublicContactBodyTooLargeError extends Error {}
export class PublicContactInvalidBodyError extends Error {}

export function isSameOriginContactRequest(headers: Headers, origin: string): boolean {
  const fetchSite = headers.get('sec-fetch-site')
  const suppliedOrigin = headers.get('origin')
  return (
    (fetchSite === null || fetchSite === 'same-origin' || fetchSite === 'none') &&
    (suppliedOrigin === null || suppliedOrigin === origin)
  )
}

export async function readPublicContactRequest(request: Request): Promise<unknown> {
  try {
    return await parsePublicContactRequest(request)
  } catch (error) {
    if (error instanceof PublicContactBodyTooLargeError) throw error
    throw new PublicContactInvalidBodyError()
  }
}

async function parsePublicContactRequest(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > maximumContactRequestBytes)
    throw new PublicContactBodyTooLargeError()
  if (!request.body) return null

  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let received = 0
  let text = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    if (received > maximumContactRequestBytes) {
      await reader.cancel()
      throw new PublicContactBodyTooLargeError()
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}
