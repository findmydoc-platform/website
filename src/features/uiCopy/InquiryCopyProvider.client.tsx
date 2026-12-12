'use client'

import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'

import type { InquiryMessages } from '@/features/uiCopy/inquiry'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export function InquiryCopyProvider({
  children,
  locale,
  messages,
}: {
  children: ReactNode
  locale: UiCopyLocale
  messages: InquiryMessages
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  )
}
