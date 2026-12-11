'use client'

import {
  PatientInquiriesPage,
  type PatientInquiriesPageActions,
} from '@/components/templates/PatientInquiriesPage/Component'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'
import type { PatientInquiryQueueDTO } from '@/features/inquiryCommunication/contracts'
import { createInitialPatientInquiriesState } from '@/features/patientInquiries/model'
import type { PatientInquiryDetailView } from '@/features/patientInquiries/viewModel'
import { InquiryCopyProvider } from '@/features/uiCopy/InquiryCopyProvider.client'
import type { InquiryMessages } from '@/features/uiCopy/inquiry'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'

const noop = () => undefined
const actions: PatientInquiriesPageActions = {
  clearFailedMessage: noop,
  goBack: noop,
  loadMore: noop,
  retryDetail: noop,
  retryQueue: noop,
  retrySend: noop,
  selectFile: noop,
  selectFilter: noop,
  selectInquiry: noop,
  sendMessage: noop,
  submitAppeal: async () => ({ ok: false }),
  submitReport: async () => ({ ok: false }),
  updateMessage: noop,
}

const clinicName = 'Sample Clinic for Restorative Dentistry and Oral Surgery'
const requestDate = '2030-01-03T08:00:00Z'
const replyDate = '2030-01-03T09:00:00Z'
const expiryDate = '2030-01-10T08:00:00Z'
const fixtureId = 'copy-preview'

export function PatientInquiriesCopyPreview({
  detail,
  locale,
  messages,
  root,
}: {
  detail: boolean
  locale: UiCopyLocale
  messages: InquiryMessages
  root: string
}) {
  const reply = locale === 'de' ? 'Wir haben Ihre Anfrage erhalten.' : 'We received your inquiry.'
  const inquiry: PatientInquiryDetailView = {
    id: fixtureId,
    binding: {
      kind: 'patient',
      conversationId: 'copy-example',
      patient: { id: 'copy-example', displayName: 'Sample Patient' },
      canReply: true,
    },
    clinic: { id: 'copy-example', displayName: clinicName, messagingAvailable: true },
    patientName: 'Sample Patient',
    createdAt: requestDate,
    lastActivityAt: replyDate,
    latestActivityKind: 'external-message',
    handlingStatus: 'contacted',
    lifecycle: 'open',
    revision: 1,
    interest: { label: locale === 'de' ? 'Beratung zu Zahnimplantaten' : 'Dental implant consultation' },
    preview: reply,
    unread: { count: 1, isUnread: true },
    actions: {
      canAddInternalNote: false,
      canChangeHandlingStatus: false,
      canChangeLifecycle: false,
      canMarkRead: false,
      canMarkUnread: false,
      canReply: true,
      canRevealContact: false,
      canView: true,
    },
    attachmentConstraints: {
      acceptedMimeTypes: ['application/pdf'],
      maxFileBytes: 5 * 1024 * 1024,
      maxFilesPerMessage: 1,
    },
    contact: { mode: 'collapsed' },
    originalRequest: {
      message:
        locale === 'de' ? 'Ich möchte mich zu Implantaten beraten lassen.' : 'I would like to discuss dental implants.',
      preferredContactWindow: 'no_preference',
      treatmentTimeline: 'within_one_month',
    },
    timeline: [
      {
        actor: { displayName: clinicName, isCurrentActor: false, kind: 'clinic' },
        createdAt: replyDate,
        id: 'example-message',
        kind: 'external-message',
        text: reply,
      },
    ],
  }
  const queue: PatientInquiryQueueDTO = {
    changeCursor: 'copy-example',
    counts: { all: 1, closed: 0, open: 1 },
    items: [inquiry],
    unchanged: false,
    unreadCount: 1,
  }
  const preparations: PreparationReceipt[] = [
    { reference: 'retry-fixture', authorizedAt: requestDate, expiresAt: expiryDate, status: 'try-again', clinicName },
    {
      reference: 'check-fixture',
      authorizedAt: requestDate,
      expiresAt: expiryDate,
      status: 'outcome-unknown',
      clinicName,
    },
  ]
  const loginHref = root + localizedPatientAuthPath('/login/patient', locale)
  const state = createInitialPatientInquiriesState(detail ? fixtureId : undefined)
  return (
    <InquiryCopyProvider locale={locale} messages={messages}>
      <PatientInquiriesPage
        actions={actions}
        detailView={detail ? inquiry : undefined}
        inquiryHref={(id) => root + patientInquiriesPath(locale, id)}
        locale={locale}
        loginHref={loginHref}
        mode={detail ? 'detail' : 'index'}
        now={new Date(replyDate)}
        preparations={detail ? undefined : { items: preparations, loading: [], onRetry: noop, onCheckStatus: noop }}
        state={{
          ...state,
          queue: { status: 'ready', data: queue },
          ...(detail ? { detail: { status: 'ready', data: inquiry } } : {}),
        }}
      />
    </InquiryCopyProvider>
  )
}
