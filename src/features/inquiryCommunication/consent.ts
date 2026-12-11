import germanMessages from '@findmydoc-platform/ui-copy/de.json' with { type: 'json' }
import englishMessages from '@findmydoc-platform/ui-copy/en.json' with { type: 'json' }
import { createTranslator } from 'next-intl'
import { createHmac, timingSafeEqual } from 'node:crypto'

import { resolveTransactionalEmailEnvironment } from '@/features/transactionalEmail/environment'

import type { UiCopyLocale } from '@/i18n/requestLocale'

// Open tabs from before runtime Copy still display this packaged consent.
export function legacyInquiryConsentText(locale: UiCopyLocale = 'en'): string {
  const messages = locale === 'de' ? germanMessages : englishMessages
  return createTranslator({ locale, messages, namespace: 'website.inquiry.form' })('consent')
}

type InquiryConsentContext = {
  clinicId: string
  locale: UiCopyLocale
  kind: 'direct' | 'preparation'
}

function signConsent({ clinicId, locale, kind }: InquiryConsentContext, encodedText: string): string {
  const secret = process.env.PAYLOAD_SECRET
  if (!secret) throw new Error('Inquiry consent signing is unavailable.')
  return createHmac('sha256', secret)
    .update(
      JSON.stringify([
        'inquiry-consent-v1',
        resolveTransactionalEmailEnvironment(),
        kind,
        clinicId,
        locale,
        encodedText,
      ]),
    )
    .digest('base64url')
}

export function issueInquiryConsentEvidence(context: InquiryConsentContext, displayedText: string): string {
  const encodedText = Buffer.from(displayedText, 'utf8').toString('base64url')
  return `${encodedText}.${signConsent(context, encodedText)}`
}

export function readInquiryConsentEvidence(context: InquiryConsentContext, evidence: string): string | null {
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(evidence)
  if (!match) return null
  const encodedText = match[1]!
  const signature = match[2]!
  const expected = signConsent(context, encodedText)
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
  const displayedText = Buffer.from(encodedText, 'base64url').toString('utf8')
  return displayedText.trim() ? displayedText : null
}
