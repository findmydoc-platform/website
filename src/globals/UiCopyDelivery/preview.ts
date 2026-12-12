import { isPreviewRuntime, resolveServerRuntimeEnvironment } from '@/features/runtimePolicy'
import type { Payload, PayloadRequest } from 'payload'

export function runtimePilotEnabled(): boolean {
  return (
    process.env.UI_COPY_RUNTIME_PREVIEW === 'true' &&
    isPreviewRuntime() &&
    process.env.DEPLOYMENT_ENVIRONMENT?.trim().toLowerCase() !== 'production'
  )
}

export function isProductionCopyRuntime(): boolean {
  const marker = process.env.DEPLOYMENT_ENVIRONMENT?.trim().toLowerCase()
  return resolveServerRuntimeEnvironment() === 'production' && (!marker || marker === 'production')
}

export function runtimeCopyEnabled(): boolean {
  return runtimePilotEnabled() || (isProductionCopyRuntime() && process.env.UI_COPY_RUNTIME_PRODUCTION === 'true')
}

export async function activeUiCopyCommit(payload: Payload, req?: PayloadRequest): Promise<string | null> {
  const { activeCommit, id } = await payload.findGlobal({
    slug: 'uiCopyDelivery',
    depth: 0,
    overrideAccess: true,
    select: { activeCommit: true },
    req,
  })
  // An uninitialized Payload Global has no row yet. A malformed stored reference must fail closed.
  if (id == null && activeCommit == null) return null
  if (typeof activeCommit !== 'string' || !/^[a-f0-9]{40}$/.test(activeCommit)) {
    throw new Error('Invalid active Product UI Copy reference')
  }
  return activeCommit
}
