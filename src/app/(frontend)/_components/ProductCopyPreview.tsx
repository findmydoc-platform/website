import { PublicAuthRouteShell } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'
import { loadPublishedPageRoute } from '@/app/(frontend)/_data/loadPageRoute'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Heading } from '@/components/atoms/Heading'
import { LanguageSwitchRoute } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import { recoveryRequestCopy } from '@/features/uiCopy/passwordRecovery'
import type { copyPreviewTarget } from '@/features/uiCopy/usage/registry'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'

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

export async function ProductCopyPreview({
  root,
  target,
  title,
  allowLanguageSwitch = false,
}: {
  root: string
  target: NonNullable<ReturnType<typeof copyPreviewTarget>>
  title: string
  allowLanguageSwitch?: boolean
}) {
  const cms = target.kind === 'imprint'
  const en = target.locale === 'en'
  const recovery = localizedPatientAuthPath('/auth/password/reset', target.locale)
  const expired = target.kind === 'password-reset-expired'
  const alternateLocale = en ? 'de' : 'en'
  const cmsPath = (en ? '/en/' : '/') + cmsSlug
  const alternatePath = cms
    ? (alternateLocale === 'en' ? '/en/' : '/') + cmsSlug
    : localizedPatientAuthPath('/auth/password/reset', alternateLocale) + (expired ? '/expired' : '')
  const route = cms ? await loadPublishedPageRoute(cmsSlug, target.locale) : null
  return (
    <>
      {allowLanguageSwitch && (
        <LanguageSwitchRoute locale={target.locale} targets={{ [alternateLocale]: root + alternatePath }} />
      )}
      <nav
        aria-label={title}
        className="flex flex-wrap items-center justify-center gap-x-4 border-b border-site-divider bg-site-chrome px-4 py-2 text-sm text-primary"
      >
        <span className="text-foreground">{title}</span>
        <a
          className="py-2 underline underline-offset-4"
          aria-current={cms || expired ? undefined : 'page'}
          href={en ? root + recovery : root}
        >
          {en ? 'Reset password' : 'Passwort zurücksetzen'}
        </a>
        <a
          className="py-2 underline underline-offset-4"
          aria-current={expired ? 'page' : undefined}
          href={root + recovery + '/expired'}
        >
          {en ? 'Expired link' : 'Abgelaufener Link'}
        </a>
        <a className="py-2 underline underline-offset-4" aria-current={cms ? 'page' : undefined} href={root + cmsPath}>
          {en ? 'Legal notice' : 'Impressum'}
        </a>
        {allowLanguageSwitch && (
          <a
            className="py-2 underline underline-offset-4"
            href={root + alternatePath}
            hrefLang={alternateLocale}
            lang={alternateLocale}
          >
            {en ? 'Deutsch' : 'English'}
          </a>
        )}
      </nav>
      {cms ? (
        route ? (
          <article className="pt-12 pb-20 sm:pt-16 sm:pb-24" lang={route.locale}>
            <RenderBlocks blocks={route.page.layout} contentLocale={{ locale: route.locale, fallbackLocale: false }} />
          </article>
        ) : (
          <CopyPreviewNotice>
            {en
              ? 'The published legal notice is unavailable.'
              : 'Das veröffentlichte Impressum ist gerade nicht verfügbar.'}
          </CopyPreviewNotice>
        )
      ) : (
        <PublicAuthRouteShell>
          <ResetPasswordRequestForm
            copy={(await recoveryRequestCopy()).form}
            reason={expired ? 'expired' : undefined}
            preview
          />
        </PublicAuthRouteShell>
      )}
    </>
  )
}
