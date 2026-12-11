import { notFound } from 'next/navigation'

import { CopyPreviewNotice, ProductCopyPreview } from '@/app/(frontend)/_components/ProductCopyPreview'
import { copyEditorOrigin, personalCopyPreviewPath } from '@/features/uiCopy/author/contract'
import { resolvePersonalCopyCatalog } from '@/features/uiCopy/author/preview'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { personalRuntimeMessages } from '@/i18n/runtimeCatalog'
import { CopyPreviewRefresh } from '../CopyPreviewRefresh.client'

const notices = {
  denied: 'Für diesen Entwurf fehlt die Freigabe. Melde dich mit der Sitzung an, in der du den Entwurf geöffnet hast.',
  ended: 'Diese Vorschau wurde beendet oder ist abgelaufen.',
  unavailable: 'Der Entwurf ist gerade nicht verfügbar. Lade die Vorschau erneut.',
}

export default async function PersonalCopyPreview({ params }: { params: Promise<{ draft: string; page?: string[] }> }) {
  const editor = copyEditorOrigin()
  if (!editor || !runtimePilotEnabled()) notFound()
  const { draft, page } = await params
  const selection = await resolvePersonalCopyCatalog(draft)
  const messages = await personalRuntimeMessages(draft, 'de')
  return (
    <>
      <CopyPreviewRefresh editor={editor} />
      {messages ? (
        <ProductCopyPreview root={personalCopyPreviewPath(draft)} page={page} title="Persönliche Textvorschau" />
      ) : (
        <CopyPreviewNotice>
          {selection.status === 'denied' || selection.status === 'ended'
            ? notices[selection.status]
            : notices.unavailable}
        </CopyPreviewNotice>
      )}
    </>
  )
}
