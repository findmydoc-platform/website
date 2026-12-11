export const PERSONAL_COPY_PREVIEW_HEADER = 'x-findmydoc-personal-copy-preview'
const previewRoot = '/ui-copy-preview'
export const draftIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const copyCommitPattern = /^[a-f0-9]{40}$/
export const COPY_PREVIEW_REFRESH = 'findmydoc:ui-copy:refresh'
export const COPY_PREVIEW_READY = 'findmydoc:ui-copy:ready'

export function personalCopyPreviewPath(id: string) {
  return `${previewRoot}/${id}`
}

export function personalCopyPreviewId(path: string) {
  if (!path.startsWith(previewRoot + '/')) return null
  const id = path.slice(previewRoot.length + 1).replace(/\/$/, '')
  return draftIdPattern.test(id) ? id : null
}

export function copyEditorOrigin() {
  const configured = process.env.UI_COPY_EDITOR_ORIGIN
  if (!configured) return null
  const url = URL.parse(configured)
  if (url?.origin !== configured) return null
  if (url.protocol === 'https:') return url.origin
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && loopback ? url.origin : null
}
