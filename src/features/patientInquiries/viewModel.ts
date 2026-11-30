import type { PatientInquiryDetailDTO, InquiryTimelineItemDTO } from '@/features/inquiryCommunication/contracts'

export type PatientInquiryTimelineItemView = InquiryTimelineItemDTO & {
  attachmentDownloadHref?: string
}

export type PatientInquiryDetailView = Omit<PatientInquiryDetailDTO, 'timeline'> & {
  timeline: PatientInquiryTimelineItemView[]
}
