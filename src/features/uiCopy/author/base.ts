import type { UiCopyLocale } from '@/i18n/requestLocale'
import { readApprovedCatalog, readDraftCatalog } from '@/globals/UiCopyDelivery/catalog'

export type CopyDraftBase = { baseCommit: string; baseSource?: 'preview' | 'production' }

export function copyDraftBaseArtifact(id: string, base: CopyDraftBase) {
  return { commit: base.baseCommit, draft: base.baseSource === 'production' ? id : undefined }
}

export function readCopyDraftBase(id: string, base: CopyDraftBase, locale: UiCopyLocale) {
  const artifact = copyDraftBaseArtifact(id, base)
  return artifact.draft
    ? readDraftCatalog(artifact.draft, artifact.commit, locale)
    : readApprovedCatalog(artifact.commit, locale)
}
