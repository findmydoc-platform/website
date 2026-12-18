import { useState, useSyncExternalStore } from 'react'

export type ImmersiveVideoRenderMode = 'placeholder' | 'reduced-motion' | 'dual-crossfade' | 'native'

const DEFAULT_CROSSFADE_MS = 700
const CROSSFADE_RATIO_OF_DURATION = 0.09
const MIN_CROSSFADE_MS = 200
const MAX_CROSSFADE_MS = 1400

export const normalizeCrossfadeMs = (value: number | undefined): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CROSSFADE_MS
  return Math.min(MAX_CROSSFADE_MS, Math.max(MIN_CROSSFADE_MS, Math.round(value)))
}

export const resolveCrossfadeMs = (value: number | undefined, durationSeconds: number | null): number => {
  if (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0) {
    return normalizeCrossfadeMs(durationSeconds * 1000 * CROSSFADE_RATIO_OF_DURATION)
  }

  return normalizeCrossfadeMs(value)
}

export const normalizePlaybackRate = (value: number | undefined): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1
  return Math.min(1.2, Math.max(0.5, value))
}

export const resolveVideoRenderMode = ({
  hasVideoSource,
  shouldDisableMotion,
  withCrossfade,
  fallbackToNativeLoop,
}: {
  fallbackToNativeLoop: boolean
  hasVideoSource: boolean
  shouldDisableMotion: boolean
  withCrossfade: boolean
}): ImmersiveVideoRenderMode => {
  if (!hasVideoSource) return 'placeholder'
  if (shouldDisableMotion) return 'reduced-motion'
  if (withCrossfade && !fallbackToNativeLoop) return 'dual-crossfade'
  return 'native'
}

type VideoLayer = 'a' | 'b'
const initialPlayback = {
  layer: 'a' as VideoLayer,
  crossfading: false,
  duration: null as number | null,
  fallback: false,
  failed: false,
}

function createLoopVideos(crossfadeMs: number | undefined, playbackRate: number) {
  let playback = initialPlayback
  const videos: Partial<Record<VideoLayer, HTMLVideoElement>> = {}
  let releasePair: (() => void) | undefined
  let notify: (() => void) | undefined

  function update(patch: Partial<typeof initialPlayback>) {
    if (Object.entries(patch).every(([key, value]) => playback[key as keyof typeof playback] === value)) return
    playback = { ...playback, ...patch }
    notify?.()
  }

  function setRate(video: HTMLVideoElement) {
    video.playbackRate = playbackRate
    video.defaultPlaybackRate = playbackRate
  }

  function rewind(video: HTMLVideoElement) {
    try {
      video.currentTime = 0
    } catch {}
  }

  function metadata(video: HTMLVideoElement) {
    setRate(video)
    if (Number.isFinite(video.duration) && video.duration > 0) {
      update({ duration: video.duration })
    }
  }

  function attachPair(a: HTMLVideoElement, b: HTMLVideoElement) {
    let observing = true
    let transitioning: number | undefined
    const metadataTimeout = window.setTimeout(() => {
      if (playback.duration === null) update({ fallback: true })
    }, 4500)
    const active = playback.layer === 'a' ? a : b
    const standby = playback.layer === 'a' ? b : a
    standby.pause()
    rewind(standby)
    if (active.readyState >= 1) metadata(active)
    void active.play().catch(() => {
      if (observing) update({ failed: true })
    })

    const interval = window.setInterval(() => {
      if (transitioning !== undefined || playback.duration === null) return
      const activeVideo = playback.layer === 'a' ? a : b
      const nextVideo = playback.layer === 'a' ? b : a
      const nextLayer = playback.layer === 'a' ? 'b' : 'a'
      const activeDuration =
        Number.isFinite(activeVideo.duration) && activeVideo.duration > 0 ? activeVideo.duration : playback.duration
      const fadeMs = resolveCrossfadeMs(crossfadeMs, playback.duration)
      const fadeSeconds = Math.max(fadeMs / 1000, 0.2)
      if (activeVideo.currentTime < Math.max(activeDuration - fadeSeconds, fadeSeconds)) return

      rewind(nextVideo)
      void nextVideo.play().catch(() => {
        if (observing) update({ fallback: true })
      })
      update({ crossfading: true })
      transitioning = window.setTimeout(() => {
        transitioning = undefined
        activeVideo.pause()
        rewind(activeVideo)
        update({ layer: nextLayer, crossfading: false })
      }, fadeMs)
    }, 80)

    return () => {
      observing = false
      window.clearTimeout(metadataTimeout)
      window.clearTimeout(transitioning)
      window.clearInterval(interval)
      a.pause()
      b.pause()
    }
  }

  const attachLayer = (layer: VideoLayer) => (video: HTMLVideoElement | null) => {
    if (!video) return
    videos[layer] = video
    setRate(video)
    if (videos.a && videos.b) releasePair = attachPair(videos.a, videos.b)
    return () => {
      releasePair?.()
      releasePair = undefined
      delete videos[layer]
    }
  }
  return {
    subscribe(onChange: () => void) {
      notify = onChange
      return () => {
        notify = undefined
      }
    },
    getSnapshot: () => playback,
    getServerSnapshot: () => initialPlayback,
    attachA: attachLayer('a'),
    attachB: attachLayer('b'),
    attachNative(video: HTMLVideoElement | null) {
      if (!video) return
      setRate(video)
      return () =>
        queueMicrotask(() => {
          if (!video.isConnected) video.pause()
        })
    },
    metadata,
    fail: () => update({ failed: true }),
  }
}

export const useImmersiveVideoLoop = ({
  crossfadeMs,
  playbackRate,
  prefersReducedMotion,
  useReducedMotionFallback,
  videoUrl,
  withCrossfade,
}: {
  crossfadeMs?: number
  playbackRate?: number
  prefersReducedMotion: boolean
  useReducedMotionFallback?: boolean
  videoUrl?: string
  withCrossfade?: boolean
}) => {
  const videoSource = videoUrl?.trim() ?? ''
  const playbackRateValue = normalizePlaybackRate(playbackRate)
  const shouldDisableMotion = videoSource.length > 0 && (useReducedMotionFallback ?? true) && prefersReducedMotion
  const mode = resolveVideoRenderMode({
    hasVideoSource: videoSource.length > 0,
    fallbackToNativeLoop: false,
    shouldDisableMotion,
    withCrossfade: withCrossfade ?? true,
  })
  const mediaKey = JSON.stringify([mode, videoSource, playbackRateValue, crossfadeMs])
  const [session, setSession] = useState(() => ({
    mediaKey,
    loop: createLoopVideos(crossfadeMs, playbackRateValue),
  }))
  if (session.mediaKey !== mediaKey)
    setSession({
      mediaKey,
      loop: createLoopVideos(crossfadeMs, playbackRateValue),
    })
  const { loop } = session
  const playback = useSyncExternalStore(loop.subscribe, loop.getSnapshot, loop.getServerSnapshot)
  const renderMode = playback.failed ? 'placeholder' : mode === 'dual-crossfade' && playback.fallback ? 'native' : mode

  return {
    crossfadeDurationMs: resolveCrossfadeMs(crossfadeMs, playback.duration),
    handleVideoError: loop.fail,
    handleVideoMetadata: loop.metadata,
    isLayerVisible: (layer: VideoLayer): boolean =>
      playback.crossfading ? playback.layer !== layer : playback.layer === layer,
    playbackRateValue,
    renderMode,
    videoARef: loop.attachA,
    videoBRef: loop.attachB,
    videoSource,
    videoSourceFailed: playback.failed,
    nativeVideoRef: loop.attachNative,
  }
}
