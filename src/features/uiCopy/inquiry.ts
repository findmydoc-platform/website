import type { Messages, useTranslations } from 'next-intl'

type InquiryCatalog = Messages['website']['inquiry']
type Inbox = InquiryCatalog['inbox']
type SharedInbox = Omit<Inbox, 'metadata' | 'attachment' | 'conversation' | 'moderation' | 'options'> & {
  metadata: { index: Pick<Inbox['metadata']['index'], 'title'> }
}
type BrowserInbox = SharedInbox &
  (
    | Pick<Inbox, 'attachment' | 'conversation' | 'moderation' | 'options'>
    | { moderation: { status: Pick<Inbox['moderation']['status'], 'restricted'> } }
  )

export type InquiryMessages = {
  website: {
    inquiry: {
      inbox: BrowserInbox
      handoff?: InquiryCatalog['handoff']
    }
  }
}

export type InquiryTranslator = ReturnType<typeof useTranslations<'website.inquiry'>>

export function selectInquiryMessages(messages: Messages, mode: 'index' | 'detail'): InquiryMessages {
  const {
    inbox: { metadata, attachment, conversation, moderation, options, ...shared },
    handoff,
  } = messages.website.inquiry
  const inbox = { ...shared, metadata: { index: { title: metadata.index.title } } }
  return {
    website: {
      inquiry:
        mode === 'detail'
          ? { inbox: { ...inbox, attachment, conversation, moderation, options } }
          : { inbox: { ...inbox, moderation: { status: { restricted: moderation.status.restricted } } }, handoff },
    },
  }
}
