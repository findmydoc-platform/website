import { notFound } from 'next/navigation'

import type { informationalCopyPreviewTarget } from '@/features/uiCopy/usage/informationalPages'
import { copyPreviewHref } from '@/features/uiCopy/usage/registry'

import { renderAboutPage } from '../about/AboutRoute'
import { renderContactPage } from '../contact/ContactPage'
import { renderClinicPartnerPage } from '../partners/clinics/ClinicPartnerPage'
import { renderPublishedPostPreview } from '../posts/[slug]/postDetail'
import { renderBlogArchive } from '../posts/_components/BlogArchive'
import { ClinicApplicationPage } from '../register/clinic/ClinicApplicationPage'
import { renderFullHome } from './fullHome'
import { loadPublishedPageRoute } from './loadPageRoute'

export async function renderInformationalCopyPreview(
  target: NonNullable<ReturnType<typeof informationalCopyPreviewTarget>>,
  previewRoot: string,
) {
  const { locale } = target
  switch (target.page) {
    case 'home': {
      if (locale === 'de') return renderFullHome('de', { previewRoot })

      const route = await loadPublishedPageRoute('home', locale)
      if (!route) notFound()
      return renderFullHome(locale, {
        page: route.page,
        previewRoot,
        copyPreview: { mapLinkHref: (href) => copyPreviewHref(href, previewRoot) },
      })
    }
    case 'about':
      return renderAboutPage(locale, previewRoot)
    case 'contact':
      return renderContactPage(locale, { previewRoot })
    case 'clinic-partners':
      return renderClinicPartnerPage(locale, previewRoot)
    case 'clinic-application':
      return ClinicApplicationPage({ locale, previewRoot })
    case 'blog-archive':
      return renderBlogArchive(locale, target.pageNumber, previewRoot)
    case 'blog-post':
      if (target.slug) return renderPublishedPostPreview(target.slug, locale, previewRoot)
  }
  notFound()
}
