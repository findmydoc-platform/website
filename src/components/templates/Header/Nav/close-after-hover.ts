export function closeAfterHover(close: () => void) {
  const timer = window.setTimeout(close, 180)
  return () => window.clearTimeout(timer)
}
