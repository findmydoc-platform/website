'use client'

import { usePathname, useRouter } from 'next/navigation'

import { AdminBar } from '@/components/organisms/AdminBar'
import { exitPreview } from '@/features/preview/browser/exitPreview'
import { localizedPatientAuthPath, PATIENT_LOGIN_PATH, PATIENT_LOGOUT_PATH } from '@/i18n/patientAuthPath'

const signInAndOutPaths = new Set([
  '/admin/login',
  '/admin/logout',
  PATIENT_LOGIN_PATH,
  PATIENT_LOGOUT_PATH,
  localizedPatientAuthPath(PATIENT_LOGIN_PATH, 'en'),
  localizedPatientAuthPath(PATIENT_LOGOUT_PATH, 'en'),
])

export function AdminBarClientAdapter({ preview }: { preview: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  if (signInAndOutPaths.has(pathname.replace(/\/$/, ''))) return null

  const onPreviewExit = async () => {
    const exited = await exitPreview()
    if (!exited) return

    router.push('/')
    router.refresh()
  }

  return <AdminBar adminBarProps={{ preview }} onPreviewExit={onPreviewExit} />
}
