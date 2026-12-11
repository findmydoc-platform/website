import { notFound } from 'next/navigation'

import { PublicAuthRouteShell } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'
import { Heading } from '@/components/atoms/Heading'
import { copyEditorOrigin } from '@/features/uiCopy/author/contract'
import { resolvePersonalCopyCatalog } from '@/features/uiCopy/author/preview'
import { recoveryRequestCopy } from '@/features/uiCopy/passwordRecovery'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { personalRuntimeMessages } from '@/i18n/runtimeCatalog'
import { CopyPreviewRefresh } from './CopyPreviewRefresh.client'

const notices = {
  denied: 'Für diesen Entwurf fehlt die Freigabe. Melde dich mit der Sitzung an, in der du den Entwurf geöffnet hast.',
  ended: 'Diese Vorschau wurde beendet oder ist abgelaufen.',
  unavailable: 'Der Entwurf ist gerade nicht verfügbar. Lade die Vorschau erneut.',
}

export default async function PersonalCopyPreview({ params }: { params: Promise<{ draft: string }> }) {
  const editor = copyEditorOrigin()
  if (!editor || !runtimePilotEnabled()) notFound()
  const { draft } = await params
  const selection = await resolvePersonalCopyCatalog(draft)
  const messages = await personalRuntimeMessages(draft, 'de')
  return (
    <PublicAuthRouteShell>
      <CopyPreviewRefresh editor={editor} />
      {messages ? (
        <ResetPasswordRequestForm copy={(await recoveryRequestCopy()).form} preview />
      ) : (
        <main className="w-full max-w-md space-y-3 rounded-lg border border-site-divider bg-site-chrome p-6">
          <Heading as="h1" size="h4" align="left">
            Textvorschau
          </Heading>
          <p role="status">
            {selection.status === 'denied' || selection.status === 'ended'
              ? notices[selection.status]
              : notices.unavailable}
          </p>
        </main>
      )}
    </PublicAuthRouteShell>
  )
}
