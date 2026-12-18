export const DEFAULT_IMAGE_QUALITY = 70

export const IMAGE_QUALITIES = [DEFAULT_IMAGE_QUALITY, 75, 85, 90]

export const IMAGE_LOCAL_PATTERNS = [
  {
    pathname: '/images/**',
  },
  {
    pathname: '/api/**',
  },
  {
    pathname: '/platform-media/**',
  },
]

export const applyNextImageConfigGlobals = (config) => {
  if (typeof globalThis === 'undefined') return

  const globalWithNextImageConfig = globalThis
  globalWithNextImageConfig.__NEXT_IMAGE_OPTS = config
  globalWithNextImageConfig.__NEXT_IMAGE_OPTS_NO_SSR = config

  const isBrowserRuntime = typeof globalWithNextImageConfig.window !== 'undefined'
  if (!isBrowserRuntime) return

  const existingProcess = globalWithNextImageConfig.process
  const isNodeProcess =
    typeof existingProcess === 'object' &&
    existingProcess !== null &&
    typeof existingProcess.versions === 'object' &&
    existingProcess.versions !== null &&
    typeof existingProcess.versions.node === 'string'

  if (isNodeProcess) return

  if (typeof globalWithNextImageConfig.process !== 'object' || globalWithNextImageConfig.process === null) {
    globalWithNextImageConfig.process = { env: {} }
  }

  if (typeof globalWithNextImageConfig.process.env !== 'object' || globalWithNextImageConfig.process.env === null) {
    globalWithNextImageConfig.process.env = {}
  }

  globalWithNextImageConfig.process.env.__NEXT_IMAGE_OPTS = config
}
