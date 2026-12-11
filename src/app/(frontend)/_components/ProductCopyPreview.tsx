import { notFound } from 'next/navigation'

import { PublicAuthRouteShell } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'
import { loadPublishedPageRoute } from '@/app/(frontend)/_data/loadPageRoute'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Heading } from '@/components/atoms/Heading'
import { recoveryRequestCopy } from '@/features/uiCopy/passwordRecovery'

const cmsSlug = 'imprint'

export function CopyPreviewNotice({ children }: { children: string }) {
  return (
    <PublicAuthRouteShell>
      <section className="w-full max-w-md space-y-3 rounded-lg border border-site-divider bg-site-chrome p-6">
        <Heading as="h1" size="h4" align="left">
          Textvorschau
        </Heading>
        <p role="status">{children}</p>
      </section>
    </PublicAuthRouteShell>
  )
}

export async function ProductCopyPreview({ root, page = [], title }: { root: string; page?: string[]; title: string }) {
  const cms = page.length === 1 && page[0] === cmsSlug
  if (page.length && !cms) notFound()
  const route = cms ? await loadPublishedPageRoute(cmsSlug, 'de') : null
  return (
    <>
      <nav
        aria-label={title}
        className="flex flex-wrap items-center justify-center gap-x-4 border-b border-site-divider bg-site-chrome px-4 py-2 text-sm text-primary"
      >
        <span className="text-foreground">{title}</span>
        <a className="py-2 underline underline-offset-4" aria-current={cms ? undefined : 'page'} href={root}>
          Passwort zurücksetzen
        </a>
        <a
          className="py-2 underline underline-offset-4"
          aria-current={cms ? 'page' : undefined}
          href={root + '/' + cmsSlug}
        >
          Impressum
        </a>
      </nav>
      {cms ? (
        route ? (
          <article className="pt-12 pb-20 sm:pt-16 sm:pb-24" lang={route.locale}>
            <RenderBlocks blocks={route.page.layout} contentLocale={{ locale: route.locale, fallbackLocale: false }} />
          </article>
        ) : (
          <CopyPreviewNotice>Das veröffentlichte Impressum ist gerade nicht verfügbar.</CopyPreviewNotice>
        )
      ) : (
        <PublicAuthRouteShell>
          <ResetPasswordRequestForm copy={(await recoveryRequestCopy()).form} preview />
        </PublicAuthRouteShell>
      )}
    </>
  )
}
