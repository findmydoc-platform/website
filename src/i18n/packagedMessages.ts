import germanMessages from '@findmydoc-platform/ui-copy/de.json' with { type: 'json' }
import englishMessages from '@findmydoc-platform/ui-copy/en.json' with { type: 'json' }

import type { UiCopyLocale } from './requestLocale'

export function packagedMessages(locale: UiCopyLocale) {
  return locale === 'de' ? germanMessages : englishMessages
}
