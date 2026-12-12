import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'

import { selectInquiryMessages } from '@/features/uiCopy/inquiry'

function storyMessages(messages: typeof germanMessages) {
  const detail = selectInquiryMessages(messages, 'detail')
  const { handoff } = selectInquiryMessages(messages, 'index').website.inquiry
  return { website: { inquiry: { ...detail.website.inquiry, handoff } } }
}

export const patientInquiryStoryMessages = {
  de: storyMessages(germanMessages),
  en: storyMessages(englishMessages),
}
