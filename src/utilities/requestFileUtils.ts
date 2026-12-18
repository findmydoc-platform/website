export type RequestFile = Record<string, unknown>

export function extractFileFromRequest(req?: unknown): RequestFile | undefined {
  if (!req || typeof req !== 'object') return undefined
  const r = req as Record<string, unknown>

  if (r.file && typeof r.file === 'object') {
    return r.file as RequestFile
  }

  if (Array.isArray(r.files) && r.files.length) {
    const first = r.files[0]
    if (first && typeof first === 'object') {
      return first as RequestFile
    }
    return undefined
  }

  if (r.files && typeof r.files === 'object') {
    for (const value of Object.values(r.files)) {
      if (Array.isArray(value) && value.length) {
        const first = value[0]
        if (first && typeof first === 'object') {
          return first as RequestFile
        }
      }
      if (value && typeof value === 'object') {
        return value as RequestFile
      }
    }
  }

  return undefined
}

export function extractFileSizeFromRequest(req?: unknown): number | undefined {
  const file = extractFileFromRequest(req)
  return typeof file?.size === 'number' ? file.size : undefined
}

export function extractFileMimeTypeFromRequest(req?: unknown): string | undefined {
  const file = extractFileFromRequest(req)
  const mimeType = file?.mimetype ?? file?.mimeType ?? file?.type
  return typeof mimeType === 'string' && mimeType.length > 0 ? mimeType : undefined
}
