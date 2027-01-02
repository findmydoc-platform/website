const normalizeEnvValue = (value) => {
  if (!value) return null

  const normalized = value.trim().toLowerCase()
  return normalized.length > 0 ? normalized : null
}

const toRuntimeEnvironment = (value) => {
  if (!value) return 'unknown'
  if (value === 'preview') return 'preview'
  if (value === 'production') return 'production'
  if (value === 'development') return 'development'
  if (value === 'test') return 'test'
  return 'unknown'
}

const toNodeRuntimeEnvironment = (value) => {
  if (value === 'test') return 'test'
  return 'development'
}

const toRuntimeClass = (runtimeEnvironment) => {
  return runtimeEnvironment === 'preview' ? 'preview' : 'nonPreview'
}

const resolveServerRuntimeEnvironment = (env = process.env) => {
  const runtimeValue = normalizeEnvValue(env.VERCEL_ENV) ?? normalizeEnvValue(env.DEPLOYMENT_ENVIRONMENT)
  const runtimeEnvironment = toRuntimeEnvironment(runtimeValue)
  return runtimeEnvironment === 'unknown'
    ? toNodeRuntimeEnvironment(normalizeEnvValue(env.NODE_ENV))
    : runtimeEnvironment
}

const resolveRuntimeClass = (env = process.env) => {
  return toRuntimeClass(resolveServerRuntimeEnvironment(env))
}

const isPreviewRuntime = (env = process.env) => {
  return resolveRuntimeClass(env) === 'preview'
}

module.exports = { isPreviewRuntime }
