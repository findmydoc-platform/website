export const normalizePlaybackRate = (value: number | undefined): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1
  return Math.min(1.2, Math.max(0.5, value))
}

export function fadeToFirstFrame(video: HTMLVideoElement, crossfadeMs: number) {
  const surface = video.parentElement
  if (!surface || !Number.isFinite(crossfadeMs) || crossfadeMs <= 0 || !video.requestVideoFrameCallback) return

  const fadeSeconds = crossfadeMs / 1000
  const watchSeconds = fadeSeconds + 0.5
  let frame: number | undefined

  const reset = () => {
    video.style.opacity = ''
    surface.style.removeProperty('--loop-blur')
  }

  const render = (_now: number, { mediaTime }: VideoFrameCallbackMetadata) => {
    const remaining = video.duration - mediaTime
    if (remaining > watchSeconds) {
      reset()
      frame = undefined
      return
    }

    if (remaining < fadeSeconds) {
      const t = Math.max(0, remaining / fadeSeconds)
      const opacity = t * t * (3 - 2 * t)
      video.style.opacity = String(opacity)
      surface.style.setProperty('--loop-blur', `${12 * Math.sin(Math.PI * opacity)}px`)
    }
    frame = video.requestVideoFrameCallback(render)
  }

  const watchEnd = () => {
    if (frame === undefined && video.duration - video.currentTime <= watchSeconds) {
      frame = video.requestVideoFrameCallback(render)
    }
  }

  video.addEventListener('timeupdate', watchEnd)
  return () => {
    video.removeEventListener('timeupdate', watchEnd)
    if (frame !== undefined) video.cancelVideoFrameCallback(frame)
    reset()
  }
}
