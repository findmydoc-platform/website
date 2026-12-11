import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { getRequestConfig } from 'next-intl/server'
import { headers } from 'next/headers'

import { uiCopyLocaleFromHeaders } from '@/i18n/requestLocale'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { pilotRuntimeMessages } from '@/i18n/runtimeCatalog'

export default getRequestConfig(async ({ locale: explicitLocale }) => {
  const selectedLocale = explicitLocale === 'de' || explicitLocale === 'en' ? explicitLocale : null
  const requestHeaders = !selectedLocale || runtimePilotEnabled() ? await headers() : null
  const locale = selectedLocale ?? uiCopyLocaleFromHeaders(requestHeaders!)
  const messages = requestHeaders ? await pilotRuntimeMessages(requestHeaders, locale) : null
  return { locale, messages: messages ?? (locale === 'de' ? germanMessages : englishMessages) }
})
