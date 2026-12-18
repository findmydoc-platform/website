export function afterNextPaint(start: () => void | (() => void)) {
  let task: number | undefined
  let stop: void | (() => void)
  const frame = window.requestAnimationFrame(() => {
    task = window.setTimeout(() => {
      stop = start()
    }, 0)
  })

  return () => {
    window.cancelAnimationFrame(frame)
    window.clearTimeout(task)
    stop?.()
  }
}
