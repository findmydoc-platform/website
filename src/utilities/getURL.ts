import canUseDOM from './canUseDOM'

const normalizeEnvValue = (value?: string) => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

const toHttpsURL = (value?: string) => {
  const normalized = normalizeEnvValue(value)
  if (!normalized) return undefined

  const hostOrUrl = normalized.replace(/^https?:\/\//i, '')
  return `https://${hostOrUrl}`
}

export const getServerSideURL = () => {
  let url = normalizeEnvValue(process.env.NEXT_PUBLIC_SERVER_URL)

  if (!url) {
    const vercelUrl = toHttpsURL(process.env.VERCEL_PROJECT_PRODUCTION_URL)
    if (vercelUrl) return vercelUrl
  }

  if (!url) {
    url = 'http://localhost:3000'
  }

  return url
}

export const getClientSideURL = () => {
  if (canUseDOM) {
    const protocol = window.location.protocol
    const domain = window.location.hostname
    const port = window.location.port

    return `${protocol}//${domain}${port ? `:${port}` : ''}`
  }

  const vercelUrl = toHttpsURL(process.env.VERCEL_PROJECT_PRODUCTION_URL)
  if (vercelUrl) {
    return vercelUrl
  }

  return normalizeEnvValue(process.env.NEXT_PUBLIC_SERVER_URL) || ''
}
