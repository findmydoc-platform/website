import { HOME_COPY_PREVIEW_PATHS } from '@/i18n/informationalCopyPaths'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { sanitizeInternalRedirectPathOrNull } from '@/utilities/routing/sanitizeInternalRedirectPath'
import { clinicProfilePreviewTarget, clinicUsage } from './clinic'
import { informationalCopyPreviewTarget, informationalCopyUsage } from './informationalPages'
import { listingComparisonPreviewTarget, listingComparisonUsage, savedClinicsUsage } from './listingComparison'
import { passwordRecoveryUsage, resetFormCopyPreviewTarget } from './passwordRecovery'
import { patientAccountPreviewTarget, patientAccountUsage } from './patientAccount'
import { publicChromeUsage } from './publicChrome'

type LocalizedPaths = Record<UiCopyLocale, string>
type Named = { id: string; label: string }
type Placement = {
  key: string
  page: Named & { routes: LocalizedPaths }
  component: Named
  states: ReadonlyArray<Named & { paths: LocalizedPaths }>
  editable: boolean
}

// Keep feature-owned placements in separate files. The Website composes only the previews implemented by this build.
export const copyUsage: readonly Placement[] = [
  ...passwordRecoveryUsage,
  ...publicChromeUsage,
  ...clinicUsage,
  ...listingComparisonUsage,
  ...savedClinicsUsage,
  ...informationalCopyUsage,
  ...patientAccountUsage,
]

export function copyPreviewTarget(page: string[] = []) {
  const path = '/' + page.join('/')
  if (path === '/') return { kind: 'password-reset-request', locale: 'de' } as const
  if (path === '/imprint') return { kind: 'imprint', locale: 'de' } as const
  if (path === '/en/imprint') return { kind: 'imprint', locale: 'en' } as const
  return (
    resetFormCopyPreviewTarget(path) ??
    clinicProfilePreviewTarget(path) ??
    listingComparisonPreviewTarget(path) ??
    informationalCopyPreviewTarget(path) ??
    patientAccountPreviewTarget(path)
  )
}

export function copyPreviewHref(href: string, root: string): string {
  if (sanitizeInternalRedirectPathOrNull({ nextPath: href }) !== href) return href

  const [pathname] = href.split(/[?#]/, 1)
  if (!pathname) return href
  const previewPath = pathname === '/' ? HOME_COPY_PREVIEW_PATHS.de : pathname.replace(/\/$/, '')
  if (!copyPreviewTarget(previewPath.slice(1).split('/'))) return href

  return root + previewPath + href.slice(pathname.length)
}
