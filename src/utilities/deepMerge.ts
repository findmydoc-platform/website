export function isObject(item: unknown): item is Record<string, unknown> {
  return typeof item === 'object' && item !== null && !Array.isArray(item)
}

export default function deepMerge<T, R>(target: T, source: R): T {
  if (!isObject(target) || !isObject(source)) {
    return { ...target }
  }

  const output = { ...target }
  const merged: Record<string, unknown> = output
  Object.keys(source).forEach((key) => {
    if (isObject(source[key]) && key in target) {
      merged[key] = deepMerge(target[key], source[key])
    } else {
      Object.assign(merged, { [key]: source[key] })
    }
  })

  return output
}
