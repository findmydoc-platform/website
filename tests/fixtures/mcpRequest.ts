import { createLocalReq, type Payload } from 'payload'

type JsonSchema = {
  properties?: Record<string, { const?: unknown; enum?: unknown[] }>
  required?: string[]
  oneOf?: JsonSchema[]
}

type McpResult = {
  tools?: Array<{ name: string; inputSchema: JsonSchema }>
  isError?: boolean
  structuredContent?: Record<string, unknown>
  content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>
}

export async function postMcpBody(payload: Payload, token: string, body: unknown): Promise<Response> {
  const endpoint = payload.config.endpoints.find(({ path, method }) => path === '/mcp' && method === 'post')
  if (!endpoint) throw new Error('Expected the MCP POST endpoint')
  const http = new Request('http://localhost:3000/api/mcp', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(body),
  })
  const req = await createLocalReq(
    { req: { method: http.method, url: http.url, headers: http.headers, body: http.body } },
    payload,
  )
  return endpoint.handler(req)
}

export async function sendMcpRequest(
  payload: Payload,
  token: string,
  request:
    { method: 'tools/list' } | { method: 'tools/call'; params: { name: string; arguments: Record<string, unknown> } },
): Promise<{ result?: McpResult; error?: { message: string } }> {
  const response = await postMcpBody(payload, token, { jsonrpc: '2.0', id: 1, ...request })
  if (response.status !== 200) throw new Error('Unexpected MCP HTTP status ' + response.status)
  const text = await response.text()
  const event = text.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(event ? event.slice(5) : text)
}
