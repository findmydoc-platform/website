export function afterNextPaint(start: () => void | (() => void), delayMs = 0) {
  let task: number | undefined
  let stop: void | (() => void)
  const frame = window.requestAnimationFrame(() => {
    task = window.setTimeout(() => {
      stop = start()
    }, delayMs)
  })

  return () => {
    window.cancelAnimationFrame(frame)
    window.clearTimeout(task)
    stop?.()
  }
}
