import type { ReactNode } from 'react'

import { CmsPageArticle, loadCmsPageDisclosureSettings } from '@/app/(frontend)/_components/CmsPageArticle'
import { PublicAuthRouteShell } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'
import { loadPublishedPageRoute } from '@/app/(frontend)/_data/loadPageRoute'
import { renderInformationalCopyPreview } from '@/app/(frontend)/_data/informationalCopyPreview'
import { renderClinicCopyPreview } from '@/app/(frontend)/clinics/[slug]/clinicProfile'
import {
  renderListingComparisonPreview,
  type ListingComparisonPageArgs,
} from '@/app/(frontend)/listing-comparison/ListingComparisonPage'
import { Heading } from '@/components/atoms/Heading'
import { LanguageSwitchRoute } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import { recoveryRequestCopy } from '@/features/uiCopy/passwordRecovery'
import { PatientAccountCopyPreview } from '@/features/uiCopy/usage/PatientAccountCopyPreview'
import { patientAccountPreviewStates } from '@/features/uiCopy/usage/patientAccount'
import { copyPreviewHref, type copyPreviewTarget } from '@/features/uiCopy/usage/registry'
import { HOME_COPY_PREVIEW_PATHS } from '@/i18n/informationalCopyPaths'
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
  searchParams,
  allowLanguageSwitch = false,
}: {
  root: string
  target: NonNullable<ReturnType<typeof copyPreviewTarget>>
  title: string
  allowLanguageSwitch?: boolean
} & ListingComparisonPageArgs) {
  const cms = target.kind === 'imprint'
  const en = target.locale === 'en'
  const recovery = localizedPatientAuthPath('/auth/password/reset', target.locale)
  const expired = target.kind === 'password-reset-expired'
  const reset = target.kind === 'password-reset-request'
  const home = target.kind === 'informational-page' && target.page === 'home'
  const patient = 'scope' in target && target.scope === 'patient-account' ? target : null
  const showLanguageSwitch = allowLanguageSwitch && (patient !== null || cms || expired || reset)
  const alternateLocale = en ? 'de' : 'en'
  const cmsPath = (en ? '/en/' : '/') + cmsSlug
  const alternatePath = patient
    ? patientAccountPreviewStates[patient.kind].paths[alternateLocale]
    : cms
      ? (alternateLocale === 'en' ? '/en/' : '/') + cmsSlug
      : localizedPatientAuthPath('/auth/password/reset', alternateLocale) + (expired ? '/expired' : '')
  let content: ReactNode
  if ('scope' in target) {
    content = <PatientAccountCopyPreview root={root} target={target} />
  } else {
    switch (target.kind) {
      case 'clinic-profile':
        content = await renderClinicCopyPreview(target.locale, target.slug, root)
        break
      case 'listing-comparison':
        content = await renderListingComparisonPreview({ locale: target.locale, root, searchParams })
        break
      case 'informational-page':
        content = await renderInformationalCopyPreview(target, root)
        break
      case 'imprint': {
        const route = await loadPublishedPageRoute(cmsSlug, target.locale)
        content = route ? (
          <CmsPageArticle
            layout={route.page.layout}
            locale={route.locale}
            copyPreview={{ mapLinkHref: (href) => copyPreviewHref(href, root) }}
            aiImageDisclosureSettings={await loadCmsPageDisclosureSettings(route.page.layout, route.locale, true)}
          />
        ) : (
          <CopyPreviewNotice>
            {en
              ? 'The published legal notice is unavailable.'
              : 'Das veröffentlichte Impressum ist gerade nicht verfügbar.'}
          </CopyPreviewNotice>
        )
        break
      }
      case 'password-reset-request':
      case 'password-reset-expired':
        content = (
          <PublicAuthRouteShell>
            <ResetPasswordRequestForm
              copy={(await recoveryRequestCopy()).form}
              reason={expired ? 'expired' : undefined}
              preview
            />
          </PublicAuthRouteShell>
        )
        break
    }
  }
  return (
    <>
      {showLanguageSwitch && (
        <LanguageSwitchRoute locale={target.locale} targets={{ [alternateLocale]: root + alternatePath }} />
      )}
      <nav
        aria-label={title}
        className="flex flex-wrap items-center justify-center gap-x-4 border-b border-site-divider bg-site-chrome px-4 py-2 text-sm text-primary"
      >
        <span className="text-foreground">{title}</span>
        <a
          className="py-2 underline underline-offset-4"
          aria-current={home ? 'page' : undefined}
          href={root + HOME_COPY_PREVIEW_PATHS[target.locale]}
        >
          {en ? 'Home' : 'Startseite'}
        </a>
        <a
          className="py-2 underline underline-offset-4"
          aria-current={reset ? 'page' : undefined}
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
        {showLanguageSwitch && (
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
      {content}
    </>
  )
}
