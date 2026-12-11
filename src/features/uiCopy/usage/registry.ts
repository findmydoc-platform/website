import type { UiCopyLocale } from '@/i18n/requestLocale'
import { passwordRecoveryPreviewTarget, passwordRecoveryUsage } from './passwordRecovery'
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
export const copyUsage: readonly Placement[] = [...passwordRecoveryUsage, ...publicChromeUsage]

export function copyPreviewTarget(page: string[] = []) {
  const path = '/' + page.join('/')
  if (path === '/') return { kind: 'password-reset-request', locale: 'de' } as const
  if (path === '/imprint') return { kind: 'imprint', locale: 'de' } as const
  if (path === '/en/imprint') return { kind: 'imprint', locale: 'en' } as const
  return passwordRecoveryPreviewTarget(path)
}
