import { notFound } from 'next/navigation'

import { CopyPreviewNotice, ProductCopyPreview } from '@/app/(frontend)/_components/ProductCopyPreview'
import type { ListingComparisonPageArgs } from '@/app/(frontend)/listing-comparison/ListingComparisonPage'
import { teamCopyReviewPath } from '@/features/uiCopy/review/contract'
import { resolveTeamCopyCatalog } from '@/features/uiCopy/review/preview'
import { copyPreviewTarget } from '@/features/uiCopy/usage/registry'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { teamRuntimeMessages } from '@/i18n/runtimeCatalog'

export default async function TeamCopyReview({
  params,
  searchParams,
}: {
  params: Promise<{ draft: string; commit: string; page?: string[] }>
} & ListingComparisonPageArgs) {
  if (!runtimePilotEnabled()) notFound()
  const { draft, commit, page } = await params
  const target = copyPreviewTarget(page)
  if (!target) notFound()
  const identity = draft + '/' + commit
  const access = await resolveTeamCopyCatalog(identity)
  const english = target.locale === 'en'
  if (access === 'denied') {
    return (
      <CopyPreviewNotice>
        {english
          ? 'Sign in with an authorized findmydoc account to open this team preview.'
          : 'Für diese Teamvorschau brauchst du ein berechtigtes findmydoc-Konto.'}
      </CopyPreviewNotice>
    )
  }
  if (access === 'expired') {
    return (
      <CopyPreviewNotice>
        {english ? 'This team preview has expired.' : 'Diese Teamvorschau ist abgelaufen.'}
      </CopyPreviewNotice>
    )
  }
  if (!(await teamRuntimeMessages(identity, target.locale))) {
    return (
      <CopyPreviewNotice>
        {english
          ? 'This team preview is temporarily unavailable.'
          : 'Diese Teamvorschau ist gerade nicht verfügbar oder wurde bereits entfernt.'}
      </CopyPreviewNotice>
    )
  }
  return (
    <ProductCopyPreview
      root={teamCopyReviewPath(draft, commit)}
      target={target}
      searchParams={searchParams}
      title={english ? 'Team preview' : 'Teamvorschau'}
      allowLanguageSwitch
    />
  )
}
