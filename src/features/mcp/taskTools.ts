import type { MCPAccessSettings } from '@payloadcms/plugin-mcp'
import { APIError, type PayloadRequest } from 'payload'
import { z } from 'zod'
import { McpOnboardingError } from '@/features/clinicOnboarding/publicError'
import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'

const errorMessages = {
  forbidden: 'The current MCP key or its owner does not have access to this action.',
  invalid_input: 'The input or selected reference is invalid.',
  conflict: 'The selected record changed. Read the current values before preparing the change again.',
  write_indeterminate: 'The write outcome is unknown. Read the current record before retrying.',
  unavailable: 'The action is temporarily unavailable.',
  image_too_large: 'The image exceeds the MCP response size limit.',
} as const

export class McpTaskError extends Error {
  constructor(
    readonly code: keyof typeof errorMessages,
    message: string = errorMessages[code],
  ) {
    super(message)
    this.name = 'McpTaskError'
  }
}

export type TaskGrantSection = {
  name: string
  label: string
  description: string
  grants: Readonly<Record<string, { label: string; description: string }>>
}

type TaskGrant = `${string}.${string}`
type RequiredGrants = readonly [TaskGrant, ...TaskGrant[]]
type TaskResult = Record<string, unknown>
const imageBlock = Symbol('MCP image block')
// Allow a 3.1 MB upload after Base64 encoding and reserve space for JSON-RPC and SSE framing.
const maxImageResultBytes = 4_200_000

export function taskImage(metadata: TaskResult, image: { data: string; mimeType: string }): TaskResult {
  return { ...metadata, [imageBlock]: { type: 'image' as const, ...image } }
}

type TaskAction = {
  grants: RequiredGrants
  schema: z.ZodObject
  write: boolean
  invoke: (req: PayloadRequest, input: Record<string, unknown>) => Promise<TaskResult>
}

type TaskTool = {
  name: string
  description: string
  grantOptions: readonly RequiredGrants[]
  parameters: (req: PayloadRequest) => z.ZodType
  handler: (input: Record<string, unknown>, req: PayloadRequest) => Promise<ReturnType<typeof taskResponse>>
}

const currentGrants = new WeakMap<PayloadRequest, ReadonlySet<TaskGrant>>()

const hasAllGrants = (req: PayloadRequest, required: RequiredGrants): boolean =>
  required.every((grant) => currentGrants.get(req)?.has(grant) === true)

export function mapTaskToolGrants(
  req: PayloadRequest,
  settings: MCPAccessSettings,
  tools: readonly TaskTool[],
): MCPAccessSettings {
  const active = new Set<TaskGrant>()
  for (const grant of new Set(tools.flatMap(({ grantOptions }) => grantOptions.flat()))) {
    const [group, action] = grant.split('.')
    if (!group || !action || !Object.hasOwn(settings, group)) continue
    const values = settings[group]
    if (values && typeof values === 'object' && Object.hasOwn(values, action) && Reflect.get(values, action) === true) {
      active.add(grant)
    }
  }
  currentGrants.set(req, active)
  return {
    user: settings.user,
    'payload-mcp-tool': Object.fromEntries(
      tools.map(({ name, grantOptions }) => [name, grantOptions.some((grants) => hasAllGrants(req, grants))]),
    ),
  }
}

function taskResponse(data: TaskResult, isError = false) {
  const { [imageBlock]: image, ...structuredContent } = data as TaskResult & {
    [imageBlock]?: { type: 'image'; data: string; mimeType: string }
  }
  const response = {
    content: [image ?? { type: 'text' as const, text: JSON.stringify(structuredContent) }],
    structuredContent,
    ...(isError ? { isError } : {}),
  }
  if (image && Buffer.byteLength(JSON.stringify(response)) > maxImageResultBytes) {
    throw new McpTaskError('image_too_large')
  }
  return response
}

function errorResponse(error: unknown, write: boolean) {
  if (error instanceof McpOnboardingError && [400, 409].includes(error.status)) {
    return taskResponse(
      {
        code: error.status === 409 ? 'conflict' : 'invalid_input',
        reason: error.reason,
        message: error.message,
      },
      true,
    )
  }
  let failure: McpTaskError
  if (error instanceof McpTaskError) {
    failure = error
  } else if (error instanceof APIError && (error.status === 401 || error.status === 403)) {
    failure = new McpTaskError('forbidden')
  } else if (error instanceof APIError && [400, 404, 422].includes(error.status)) {
    failure = new McpTaskError('invalid_input')
  } else if (error instanceof APIError && error.status === 409) {
    failure = new McpTaskError('conflict')
  } else {
    failure = new McpTaskError(write ? 'write_indeterminate' : 'unavailable')
  }
  return taskResponse({ code: failure.code, message: failure.message }, true)
}

export function defineTaskAction<Input extends z.ZodObject>(
  grants: RequiredGrants,
  schema: Input,
  run: (req: PayloadRequest, input: z.output<Input>) => Promise<TaskResult>,
  { write = false }: { write?: boolean } = {},
): TaskAction {
  return {
    grants,
    schema,
    write,
    invoke: async (req, input) => {
      if (!hasAllGrants(req, grants)) throw new McpTaskError('forbidden')
      const parsed = schema.safeParse(input)
      if (!parsed.success) throw new McpTaskError('invalid_input')
      await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
      return run(req, parsed.data)
    },
  }
}

function publishableSchema(input: z.ZodType) {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(input, { io: 'input' })
  return schema
}

function advertisedInput(schema: z.core.JSONSchema.JSONSchema): z.ZodType {
  // The SDK validates this permissive object before the handler. The handler checks grants first,
  // then strictly parses the selected action so unauthorized siblings are reported as denied.
  return z.looseObject({}).meta(schema)
}

async function runTask(action: TaskAction | undefined, req: PayloadRequest, input: Record<string, unknown>) {
  try {
    if (!action) throw new McpTaskError('invalid_input')
    return taskResponse(await action.invoke(req, input))
  } catch (error) {
    return errorResponse(error, action?.write ?? false)
  }
}

export function defineTaskTool(name: string, description: string, action: TaskAction): TaskTool {
  return {
    name,
    description,
    grantOptions: [action.grants],
    parameters: () => advertisedInput(publishableSchema(action.schema)),
    handler: (input, req) => runTask(action, req, input),
  }
}

export function defineGroupedTaskTool(
  name: string,
  description: string,
  actions: Readonly<Record<string, TaskAction>>,
): TaskTool {
  const variants = Object.entries(actions).map(([action, definition]) => {
    const input = z.strictObject({ ...definition.schema.shape, action: z.literal(action) })
    const schema = definition.schema.description ? input.describe(definition.schema.description) : input
    return { action, grants: definition.grants, schema: publishableSchema(schema) }
  })

  return {
    name,
    description,
    grantOptions: variants.map(({ grants }) => grants),
    parameters: (req) => {
      const allowed = variants.filter(({ grants }) => hasAllGrants(req, grants))
      return advertisedInput({
        properties: { action: { type: 'string', enum: allowed.map(({ action }) => action) } },
        required: ['action'],
        oneOf: allowed.map(({ schema }) => schema),
      })
    },
    handler: ({ action, ...input }, req) =>
      runTask(typeof action === 'string' && Object.hasOwn(actions, action) ? actions[action] : undefined, req, input),
  }
}
