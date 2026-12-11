import Link from 'next/link'

import { Button } from '@/components/atoms/button'
import type { BreadcrumbItem } from '@/components/molecules/Breadcrumb'
import { BlogHero } from '@/components/organisms/Blog/BlogHero'
import { CmsLanguageSwitchRoute } from '@/features/languageSwitch/CmsLanguageSwitchRoute.client'
import { CmsDocumentLanguage } from '@/features/uiCopy/DocumentLanguage.client'
import { getPublicErrorCopy } from '@/features/uiCopy/publicErrors'

export async function cmsTranslationNoticeTitle() {
  return (await getPublicErrorCopy('en')).germanAvailable
}

export function CmsTranslationUnavailable({
  germanPath,
  breadcrumbs,
  copy,
}: {
  germanPath: string
  breadcrumbs?: BreadcrumbItem[]
  copy: Pick<Awaited<ReturnType<typeof getPublicErrorCopy>>, 'germanAvailable' | 'readGerman'>
}) {
  return (
    <div lang="en">
      <CmsDocumentLanguage locale="en" />
      <CmsLanguageSwitchRoute locale="en" targets={{ de: germanPath }} />
      <BlogHero
        title={copy.germanAvailable}
        subtitle={null}
        breadcrumbs={breadcrumbs}
        action={
          <Button asChild size="lg" className="hover:bg-primary-hover">
            <Link href={germanPath} hrefLang="de" prefetch={false}>
              {copy.readGerman}
            </Link>
          </Button>
        }
      />
    </div>
  )
}
