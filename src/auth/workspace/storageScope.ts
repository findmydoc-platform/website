import { workspaceRuntime } from './configuration'

export function workspaceStorageScope() {
  const runtime = workspaceRuntime()
  if (!runtime) throw new Error('Workspace storage unavailable')
  const prefix = 'auth-workspace:v1:' + runtime.environment + ':'
  return {
    session: prefix + 'session:',
    writer: prefix + 'writer:',
    challenge: prefix + 'challenge:',
  }
}
