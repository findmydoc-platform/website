import { isObject } from '@/utilities/deepMerge'

export function firstPayloadErrorMessage(value: unknown): string | undefined {
  if (!isObject(value) || !Array.isArray(value.errors)) return undefined

  const first: unknown = value.errors[0]
  if (!isObject(first) || typeof first.message !== 'string') return undefined

  return first.message.trim() ? first.message : undefined
}
