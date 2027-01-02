'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useCallback, type ReactNode } from 'react'

import { COPY_PREVIEW_READY, COPY_PREVIEW_REFRESH } from '@/features/uiCopy/author/contract'

export function CopyPreviewRefresh({ editor, children }: { editor: string; children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const connectEditor = useCallback(
    (preview: HTMLDivElement | null) => {
      if (!preview) return
      function refresh(event: MessageEvent) {
        if (event.source === window.parent && event.origin === editor && event.data?.type === COPY_PREVIEW_REFRESH) {
          router.refresh()
        }
      }
      window.addEventListener('message', refresh)
      if (window.parent !== window) window.parent.postMessage({ type: COPY_PREVIEW_READY, pathname }, editor)
      return () => window.removeEventListener('message', refresh)
    },
    [editor, pathname, router],
  )
  return (
    <div ref={connectEditor} className="contents">
      {children}
    </div>
  )
}
