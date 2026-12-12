export const PERSONAL_COPY_PREVIEW_HEADER = 'x-findmydoc-personal-copy-preview'
const previewRoot = '/ui-copy-preview'
export const COPY_EDITOR_LEASE_HEADER = 'x-findmydoc-editor-lease'
export const copyLocales = ['de', 'en'] as const
export const draftIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const copyCommitPattern = /^[a-f0-9]{40}$/
export const COPY_PREVIEW_REFRESH = 'findmydoc:ui-copy:refresh'
export const COPY_PREVIEW_READY = 'findmydoc:ui-copy:ready'

export function personalCopyPreviewPath(id: string, lease?: string) {
  return `${previewRoot}/${id}${lease ? `/session/${lease}` : ''}`
}

export function personalCopyPreviewIdentity(id: string, page: string[] = []) {
  if (!draftIdPattern.test(id)) return null
  if (page[0] !== 'session') return { id, identity: id, lease: null, page }
  const [, lease] = page
  if (!lease || !draftIdPattern.test(lease)) return null
  return { id, identity: `${id}/session/${lease}`, lease, page: page.slice(2) }
}

export function personalCopyPreviewRequest(path: string) {
  if (!path.startsWith(previewRoot + '/')) return null
  const [id = '', ...page] = path
    .slice(previewRoot.length + 1)
    .split('/')
    .filter(Boolean)
  return personalCopyPreviewIdentity(id, page)
}
