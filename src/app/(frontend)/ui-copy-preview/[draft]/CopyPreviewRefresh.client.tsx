'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

import { COPY_PREVIEW_READY, COPY_PREVIEW_REFRESH } from '@/features/uiCopy/author/contract'

export function CopyPreviewRefresh({ editor }: { editor: string }) {
  const router = useRouter()
  useEffect(() => {
    function refresh(event: MessageEvent) {
      if (event.source === window.parent && event.origin === editor && event.data?.type === COPY_PREVIEW_REFRESH) {
        router.refresh()
      }
    }
    window.addEventListener('message', refresh)
    if (window.parent !== window) window.parent.postMessage({ type: COPY_PREVIEW_READY }, editor)
    return () => window.removeEventListener('message', refresh)
  }, [editor, router])
  return null
}
