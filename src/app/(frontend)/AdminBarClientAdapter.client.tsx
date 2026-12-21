'use client'

import { useRouter } from 'next/navigation'

import { AdminBar } from '@/components/organisms/AdminBar'
import { exitPreview } from '@/features/preview/browser/exitPreview'

export function AdminBarClientAdapter({ preview }: { preview: boolean }) {
  const router = useRouter()

  const onPreviewExit = async () => {
    const exited = await exitPreview()
    if (!exited) return

    router.push('/')
    router.refresh()
  }

  return <AdminBar adminBarProps={{ preview }} onPreviewExit={onPreviewExit} />
}
