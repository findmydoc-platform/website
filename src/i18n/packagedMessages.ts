import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'

import type { UiCopyLocale } from './requestLocale'

export function packagedMessages(locale: UiCopyLocale) {
  return locale === 'de' ? germanMessages : englishMessages
}
