export function expireCopiedFeedback(clear: () => void) {
  const timer = window.setTimeout(clear, 2000)
  return () => window.clearTimeout(timer)
}
