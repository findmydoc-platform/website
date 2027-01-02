import type { File } from 'payload'

export function createTinyPngFile(name: string): File {
  const base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwUMMAYAj4IP8cvlVgcAAAAASUVORK5CYII='
  const data = Buffer.from(base64, 'base64')

  return {
    name,
    data,
    mimetype: 'image/png',
    size: data.length,
  }
}
