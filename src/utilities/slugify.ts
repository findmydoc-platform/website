export function slugify(s: string): string {
  return (s ?? '')
    .replace(/\s/g, '-')
    .replace(/[^\w-]+/g, '')
    .toLowerCase()
}
