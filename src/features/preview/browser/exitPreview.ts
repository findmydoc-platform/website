export async function exitPreview(): Promise<boolean> {
  const response = await fetch('/next/exit-preview').catch(() => null)
  if (response?.ok) return true

  const reason = response ? `HTTP ${response.status}` : 'network error'
  console.warn(`Could not exit preview (${reason}). Retry from the admin bar.`)
  return false
}
