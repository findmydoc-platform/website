import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'

import { selectInquiryMessages } from '@/features/uiCopy/inquiry'

export const patientInquiryStoryMessages = {
  de: selectInquiryMessages(germanMessages, true),
  en: selectInquiryMessages(englishMessages, true),
}
