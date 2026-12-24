import assert from 'node:assert/strict'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import noUncheckedJsonAssertion from '../../../scripts/eslint/no-unchecked-json-assertion.mjs'

const rule = 'findmydoc/no-unchecked-json-assertion'
const eslint = new ESLint({
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  ruleFilter: ({ ruleId }) => ruleId === rule,
})

async function lint(code: string, filePath = 'src/app/api/read/route.ts') {
  const [result] = await eslint.lintText(code, { filePath })
  assert(result, `ESLint returned no result for ${filePath}`)
  return result.messages
}

describe(rule, () => {
  it('reports the unchecked cast in a browser fetch with a fallback', async () => {
    const code = `"use client"
      const response = await fetch(url)
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>`
    expect(await lint(code, 'src/client.tsx')).toMatchObject([
      { ruleId: rule, line: 3, severity: 2, message: noUncheckedJsonAssertion.meta.messages.unchecked },
    ])
  })

  it.each(['src/fixtures/example.ts', 'src/read.generated.ts', 'src/read.stories.tsx', 'tests/tooling/read.test.ts'])(
    'does not apply the JSON assertion rule to %s',
    async (filePath) => {
      expect(await lint('new Response().json() as Promise<Item>', filePath)).toEqual([])
    },
  )

  it('reports an unchecked cast from an aliased Payload request type', async () => {
    const code = `import type { PayloadRequest as EndpointRequest } from 'payload'
      export async function handle(req: EndpointRequest) {
        return (await req.json?.()) as Item
      }`
    expect(await lint(code, 'src/endpoints/read.ts')).toMatchObject([{ ruleId: rule, line: 3 }])
  })

  it('allows Payload endpoints to validate unknown JSON with safeParse', async () => {
    const code = `import type { PayloadRequest } from 'payload'
      export async function handle(req: PayloadRequest) {
        const body: unknown = await req.json?.()
        const parsed = schema.safeParse(body)
        if (!parsed.success) return new Response(null, { status: 400 })
        return Response.json(parsed.data)
      }`
    expect(await lint(code, 'src/endpoints/read.ts')).toEqual([])
  })

  it.each([
    'type Input = Request | Response; async function read(input: Input) { return <T>await input.json() }',
    'import type { NextRequest as Input } from "next/server"; const read = (input: Input) => input.json() as Promise<T>',
    'const read = async (input?: Response) => (await input?.["json"]?.().finally(cleanup)) as unknown as T',
    'const input = new Request(url); const body: unknown = await input.json(); const alias = body; alias as T',
    'const res = ok ? cached : await globalThis.fetch(url); (await res.json()) as T',
    'const res = await fetch(url); (res && await res.clone().json()) as T',
    'const method = "json"; const res = Response.json(body); (await res[method]()) as T',
    'const send = () => fetch(url); const res = await (ready ? send() : queue(send)); await res.json() as T',
    'let res; if (ok) res = await fetch(url); else res = cached; (await res.json()) as T',
    'async function read(get: typeof fetch) { return (await (await get(url)).json()) as T }',
    'new Response().json().then(value => value as T)',
    '(await new Response().json().then(undefined, recover)) as T',
    '(await cached.then(undefined, () => new Response().json())) as T',
    '(await cached.then(parse, () => new Response().json())) as T',
    '(await fetch(url).then(null, recover).then(res => res.json())) as T',
    'fetch(url).then(res => res.json()).then(value => { const body = value; return body as T })',
    '(await fetch(url).then(async res => { return await res.json() })) as T',
    '(await fetch(url).then(res => { if (res.ok) return res.json(); return null })) as T | null',
    '(await fetch(url).then(res => { if (!res.ok) return null; else return res.json() })) as T | null',
    'const send = () => { if (ok) return fetch(url); return fallback }; (await (await send()).json()) as T',
    'const read = (res: Response) => res.json(); (await fetch(url).then(read)) as T',
    'const read: Reader = res => res.json(); (await fetch(url).then(read)) as T',
    'const res = await fetch(url); (await cache.get().catch(() => res.json())) as T',
    '(await new Response().json().finally(() => validate())) as T',
  ])('rejects an unchecked JSON assertion in %s', async (code) => {
    expect(await lint(code)).toMatchObject([{ ruleId: rule }])
  })

  it.each([
    'Response.json(body) as Response',
    '(await new Response().json().then(item => schema.parse(item), recover)) as T',
    'function read(undefined: Validator) { return new Response().json().then(undefined, recover) as Promise<T> }',
    'const result = new Response().json() as Promise<unknown>; schema.parse(await result)',
    'const json = getKey(); new Request(url)[json]() as T',
    'const response = { json: serialize }; response.json() as T',
    'import type { Response } from "express"; const write = (res: Response) => res.json() as T',
    'import type { PayloadRequest } from "adapter"; const write = (res: PayloadRequest) => res.json() as T',
    'import type { Adapter as PayloadRequest } from "payload"; const write = (res: PayloadRequest) => res.json() as T',
    'const send = () => adapter; const res = await send(); res.json() as T',
    'function fetch() { return adapter }; (await fetch().json()) as T',
    'class Request { json() { return value } }; new Request().json() as T',
    'const body = await new Response().json() as unknown; if (isItem(body)) save(body)',
    'const read = async (input: Response) => schema.parse(await input.json()) as T',
    '(await new Response().json().then(item => schema.parse(item))) as T',
    '(await fetch(url).then(res => { function nested() { return res.json() } return cached })) as T',
    'const read = async (res: Response) => schema.parse(await res.json()); (await fetch(url).then(read)) as T',
    'const read: Reader = res => res.json(); (await cache.get().then(read)) as T',
    '(await cache.get().finally(() => new Response().json())) as T',
    'let body: unknown = await new Response().json(); body = schema.parse(body); body as T',
  ])('allows checked values and unrelated methods in %s', async (code) => {
    expect(await lint(code)).toEqual([])
  })

  it('allows JSON promises of unknown and reports later casts of their values', async () => {
    const code = `const result = new Response().json() as Promise<unknown>
      schema.parse(await result)
      const unsafe = (await result) as Item
      const unsafePromise = result as Promise<Item>`
    expect(await lint(code)).toMatchObject([
      { ruleId: rule, line: 3 },
      { ruleId: rule, line: 4 },
    ])
  })

  it.each([
    'new Response().json() as Promise<Item>',
    '(await new Response().json()) as Promise<unknown>',
    'type Promise<T> = T; new Response().json() as Promise<unknown>',
    'new Response().json().then(value => value as Promise<unknown>)',
  ])('rejects an unsafe promise assertion in %s', async (code) => {
    expect(await lint(code)).toMatchObject([{ ruleId: rule }])
  })

  it('resolves shadowed names at the use site', async () => {
    const code = `const response = await fetch(url)
      function local(response: Adapter, globalThis: Library) {
        const result = globalThis.fetch(url)
        return [result.json() as T, response.json() as T]
      }`
    expect(await lint(code)).toEqual([])
  })
})
