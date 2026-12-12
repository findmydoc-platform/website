import { getRequestConfig } from 'next-intl/server'
import { headers } from 'next/headers'

import { packagedMessages } from '@/i18n/packagedMessages'
import { uiCopyLocaleFromHeaders } from '@/i18n/requestLocale'
import { runtimeCopyEnabled } from '@/globals/UiCopyDelivery/preview'
import { runtimeMessages } from '@/i18n/runtimeCatalog'

export default getRequestConfig(async ({ locale: explicitLocale }) => {
  const selectedLocale = explicitLocale === 'de' || explicitLocale === 'en' ? explicitLocale : null
  const requestHeaders = !selectedLocale || runtimeCopyEnabled() ? await headers() : null
  const locale = selectedLocale ?? uiCopyLocaleFromHeaders(requestHeaders!)
  const messages = requestHeaders ? await runtimeMessages(requestHeaders, locale) : null
  return { locale, messages: messages ?? packagedMessages(locale) }
})
