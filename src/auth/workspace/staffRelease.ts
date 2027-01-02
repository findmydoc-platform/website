import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { workspaceSettings } from './configuration'

const release = z.strictObject({
  origin: z.literal('https://findmydoc.eu'),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  version: z.string().regex(/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  deployment: z.string().regex(/^dpl_[A-Za-z0-9]+$/),
  authOrigin: z.string().regex(/^https:\/\/[a-z0-9-]+\.supabase\.co$/),
})

const admin = z.strictObject({ id: z.number().int().positive(), subject: z.uuid() })
export const staffRelease = z.discriminatedUnion('phase', [
  z.strictObject({ phase: z.literal('password'), release }),
  z.strictObject({
    phase: z.literal('continuity'),
    release,
    workspace: workspaceSettings,
    admin,
    expiresAt: z.number().int().positive(),
  }),
  z.strictObject({ phase: z.literal('google-only'), release, workspace: workspaceSettings }),
])
export type StaffRelease = z.infer<typeof staffRelease>
export type StaffTrial = z.infer<typeof admin> & { expiresAt: number }

export function validateStaffTransition(previous: StaffRelease | undefined, decision: StaffRelease) {
  if (previous?.phase === 'google-only' && decision.phase !== 'google-only')
    throw new Error('Production staff require Google.')
  if (previous && previous.release.authOrigin !== decision.release.authOrigin)
    throw new Error('Unexpected staff identity provider.')
  if (decision.phase === 'password') return
  if (decision.workspace.authOrigin !== decision.release.authOrigin) throw new Error('Unexpected Workspace provider.')
  if (previous?.phase === 'google-only') return
  if (!previous || !isDeepStrictEqual(decision.release, previous.release))
    throw new Error('Staff continuity requires the approved release.')
  const now = Date.now()
  if (decision.phase === 'continuity') {
    if (decision.expiresAt <= now || decision.expiresAt > now + 30 * 60 * 1000)
      throw new Error('Invalid staff continuity window.')
    return decision.admin
  }
  if (
    previous.phase !== 'continuity' ||
    previous.expiresAt <= now ||
    !isDeepStrictEqual(previous.workspace, decision.workspace)
  )
    throw new Error('Cutover requires the active staff continuity check.')
  return previous.admin
}

export function matchesRelease(target: StaffRelease['release']) {
  return (
    process.env.DEPLOYMENT_ENVIRONMENT === 'production' &&
    process.env.NEXT_PUBLIC_SERVER_URL === target.origin &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === target.authOrigin &&
    process.env.RELEASE_VERSION === target.version &&
    process.env.DEPLOYMENT_COMMIT_SHA === target.commit
  )
}
