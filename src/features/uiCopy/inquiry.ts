import type { Messages, useTranslations } from 'next-intl'

type InquiryCatalog = Messages['website']['inquiry']

export type InquiryMessages = {
  website: {
    inquiry: {
      inbox: Omit<InquiryCatalog['inbox'], 'metadata'> & {
        metadata: { index: Pick<InquiryCatalog['inbox']['metadata']['index'], 'title'> }
      }
      handoff?: InquiryCatalog['handoff']
    }
  }
}

export type InquiryTranslator = ReturnType<typeof useTranslations<'website.inquiry'>>

export function selectInquiryMessages(messages: Messages, includeHandoff: boolean): InquiryMessages {
  const {
    inbox: { metadata, ...inbox },
    handoff,
  } = messages.website.inquiry
  return {
    website: {
      inquiry: {
        inbox: { ...inbox, metadata: { index: { title: metadata.index.title } } },
        ...(includeHandoff ? { handoff } : {}),
      },
    },
  }
}
