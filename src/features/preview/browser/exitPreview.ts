export async function exitPreview(): Promise<void> {
  await fetch('/next/exit-preview')
}
