import { notFound } from 'next/navigation'

import { CopyPreviewNotice, ProductCopyPreview } from '@/app/(frontend)/_components/ProductCopyPreview'
import type { ListingComparisonPageArgs } from '@/app/(frontend)/listing-comparison/ListingComparisonPage'
import { personalCopyPreviewIdentity, personalCopyPreviewPath } from '@/features/uiCopy/author/contract'
import { resolvePersonalCopyCatalog } from '@/features/uiCopy/author/preview'
import { copyEditorOrigin } from '@/features/uiCopy/editorOrigins'
import { copyPreviewTarget } from '@/features/uiCopy/usage/registry'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { personalRuntimeMessages } from '@/i18n/runtimeCatalog'
import { CopyPreviewRefresh } from '../CopyPreviewRefresh.client'

const germanNotices = {
  denied: 'Für diesen Entwurf fehlt die Freigabe. Melde dich mit der Sitzung an, in der du den Entwurf geöffnet hast.',
  ended: 'Diese Vorschau wurde beendet oder ist abgelaufen.',
  unavailable: 'Der Entwurf ist gerade nicht verfügbar. Lade die Vorschau erneut.',
}

const englishNotices = {
  denied: 'Open this draft in your copy editor to use its personal preview.',
  ended: 'This preview has ended or expired.',
  unavailable: 'This draft is temporarily unavailable. Reload the preview.',
}

export default async function PersonalCopyPreview({
  params,
  searchParams,
}: { params: Promise<{ draft: string; page?: string[] }> } & ListingComparisonPageArgs) {
  const editor = copyEditorOrigin()
  if (!editor || !runtimePilotEnabled()) notFound()
  const { draft, page } = await params
  const preview = personalCopyPreviewIdentity(draft, page)
  if (!preview) notFound()
  const target = copyPreviewTarget(preview.page)
  if (!target) notFound()
  const notices = target.locale === 'de' ? germanNotices : englishNotices
  const selection = await resolvePersonalCopyCatalog(preview.identity)
  const messages = await personalRuntimeMessages(preview.identity, target.locale)
  return (
    <CopyPreviewRefresh editor={editor}>
      {messages ? (
        <ProductCopyPreview
          root={personalCopyPreviewPath(draft, preview.lease ?? undefined)}
          target={target}
          searchParams={searchParams}
          title={target.locale === 'de' ? 'Persönliche Textvorschau' : 'Personal live preview'}
        />
      ) : (
        <CopyPreviewNotice>
          {selection.status === 'denied' || selection.status === 'ended'
            ? notices[selection.status]
            : notices.unavailable}
        </CopyPreviewNotice>
      )}
    </CopyPreviewRefresh>
  )
}
