export function testSlug(fileName: string, base?: string): string {
  const fileNameBase = fileName.replace(/\.[^/.]+$/, '')
  const raw = `${base ? base + '-' : ''}test-${fileNameBase}`.toLowerCase()

  return raw
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
}
