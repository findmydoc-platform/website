import { InquiryCopyProvider } from '@/features/uiCopy/InquiryCopyProvider.client'
import { patientInquiryStoryMessages } from '@/stories/fixtures/patientInquiryCopy'
import type { Meta, StoryObj } from '@storybook/react-vite'
import * as React from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'

import { Header } from '@/components/templates/Header/Component'
import {
  PatientInquiriesPage,
  type PatientInquiriesPageActions,
} from '@/components/templates/PatientInquiriesPage/Component'
import { PublicAccountMenu } from '@/components/templates/Header/PublicAccountMenu'
import { createInitialPatientInquiriesState } from '@/features/patientInquiries/model'
import { PatientInquiriesController } from '@/features/patientInquiries/PatientInquiriesController.client'
import type { PatientInquiriesApi } from '@/features/patientInquiries/browserGateway'
import {
  activePatientInquiryDetail,
  activePatientInquiryState,
  appealSubmittedPatientInquiryDetail,
  closedPatientInquiryDetail,
  hardDeletedContentPatientInquiryDetail,
  identitySuspendedPatientInquiryDetail,
  offboardedClinicPatientInquiryDetail,
  otherParticipantRestrictedPatientInquiryDetail,
  patientInquiryQueue,
  restoredPatientInquiryDetail,
  restrictedAttachmentPatientInquiryDetail,
  restrictedPatientInquiryDetail,
} from '@/stories/fixtures/patientInquiries'
import { normalizeHeaderNavItems } from '@/utilities/normalizeNavItems'
import { headerDataWithSubmenus } from '@/stories/fixtures/siteNavigation'
import { withViewportStory } from '@/stories/utils/viewportMatrix'

const navItems = normalizeHeaderNavItems(headerDataWithSubmenus)

const reopenedPatientInquiryDetail = {
  ...activePatientInquiryDetail,
  timeline: [
    ...activePatientInquiryDetail.timeline,
    {
      actor: { displayName: 'Izmir Coast Dental', isCurrentActor: false, kind: 'clinic' as const },
      createdAt: '2026-08-24T11:55:00.000Z',
      event: 'reopened' as const,
      id: 'event-reopened',
      kind: 'system-event' as const,
    },
  ],
}

const actions: PatientInquiriesPageActions = {
  clearFailedMessage: fn(),
  goBack: fn(),
  loadMore: fn(),
  retryDetail: fn(),
  retryQueue: fn(),
  retrySend: fn(),
  selectFile: fn(),
  selectFilter: fn(),
  selectInquiry: fn(),
  sendMessage: fn(),
  submitAppeal: fn(async () => ({ ok: true })),
  submitReport: fn(async () => ({ ok: true })),
  updateMessage: fn(),
}

function ControllerFlowHarness() {
  const api = React.useMemo<PatientInquiriesApi>(() => {
    let current = activePatientInquiryDetail
    return {
      appeal: async () => ({ submitted: true }),
      attachmentDownloadHref: (attachmentId) =>
        `/api/patient/inquiries/attachments/download?attachmentId=${attachmentId}`,
      createDraft: async () => {
        throw new Error('Attachment upload is not used in this story.')
      },
      discardDraft: async () => ({ discarded: true }),
      finalizeDraft: async () => ({ finalized: true }),
      readDetail: async () => ({ changeCursor: `detail-${current.revision}`, inquiry: current, unchanged: false }),
      readQueue: async () => patientInquiryQueue,
      report: async () => ({ received: true, reportId: 'report-story' }),
      sendMessage: async (input) => {
        current = {
          ...current,
          lastActivityAt: '2026-08-24T12:05:00.000Z',
          revision: current.revision + 1,
          timeline: [
            ...current.timeline,
            {
              actor: { displayName: 'Aylin Synthetic', isCurrentActor: true, kind: 'patient' },
              createdAt: '2026-08-24T12:05:00.000Z',
              id: 'message-story-confirmed',
              kind: 'external-message',
              text: input.text,
            },
          ],
        }
        return { inquiry: current }
      },
      updateReadPosition: async () => ({ unread: { count: 0, isUnread: false } }),
      uploadDraft: async () => undefined,
    }
  }, [])
  return (
    <PatientInquiriesController
      api={api}
      messages={patientInquiryStoryMessages.en}
      initialInquiryId="inquiry-izmir"
      loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-izmir"
      mode="detail"
      pollIntervalMs={60_000}
    />
  )
}

function AppealSuccessHarness() {
  const api = React.useMemo<PatientInquiriesApi>(() => {
    let current = restrictedPatientInquiryDetail
    return {
      appeal: async () => {
        current = appealSubmittedPatientInquiryDetail
        return { submitted: true }
      },
      attachmentDownloadHref: (attachmentId) =>
        `/api/patient/inquiries/attachments/download?attachmentId=${attachmentId}`,
      createDraft: async () => {
        throw new Error('Attachment upload is not used in this story.')
      },
      discardDraft: async () => ({ discarded: true }),
      finalizeDraft: async () => ({ finalized: true }),
      readDetail: async () => ({ changeCursor: `detail-${current.revision}`, inquiry: current, unchanged: false }),
      readQueue: async () => patientInquiryQueue,
      report: async () => ({ received: true, reportId: 'report-story' }),
      sendMessage: async () => ({ inquiry: current }),
      updateReadPosition: async () => ({ unread: { count: 0, isUnread: false } }),
      uploadDraft: async () => undefined,
    }
  }, [])
  return (
    <PatientInquiriesController
      api={api}
      messages={patientInquiryStoryMessages.en}
      initialInquiryId={restrictedPatientInquiryDetail.id}
      loginHref={`/login/patient?next=%2Fpatient%2Finquiries%2F${restrictedPatientInquiryDetail.id}`}
      mode="detail"
      pollIntervalMs={60_000}
    />
  )
}

const meta = {
  title: 'Domain/Patient/Pages/PatientInquiries',
  component: PatientInquiriesPage,
  args: {
    actions,
    detailView: activePatientInquiryDetail,
    loginHref: '/login/patient?next=%2Fpatient%2Finquiries',
    mode: 'detail',
    now: new Date('2026-08-24T12:00:00.000Z'),
    state: activePatientInquiryState(),
  },
  parameters: {
    a11y: { test: 'error' },
    layout: 'fullscreen',
    docs: {
      description: {
        component: 'Private patient workspace for reviewing and replying to clinic inquiries.',
      },
    },
  },
  tags: ['autodocs', 'domain:patient', 'layer:page', 'status:stable', 'used-in:route:/patient/inquiries'],
  render: (args) => (
    <>
      <Header
        navItems={navItems}
        rightActions={
          <PublicAccountMenu
            links={{ dashboard: '/patient/inquiries', favorites: '/patient/favorites', signOut: '/logout' }}
            state={{ displayName: 'Aylin Synthetic', email: 'patient@example.test', kind: 'patient' }}
          />
        }
        showPreviewBadge={false}
      />
      <InquiryCopyProvider locale={args.locale ?? 'en'} messages={patientInquiryStoryMessages[args.locale ?? 'en']}>
        <PatientInquiriesPage {...args} />
      </InquiryCopyProvider>
    </>
  ),
} satisfies Meta<typeof PatientInquiriesPage>

export default meta
type Story = StoryObj<typeof meta>

const stateWithDetail = (detail: typeof activePatientInquiryDetail) => ({
  ...activePatientInquiryState(),
  detail: { changeCursor: `detail-${detail.id}`, data: detail, status: 'ready' as const },
  selectedInquiryId: detail.id,
})

export const Active: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('region', { name: 'Conversation with Izmir Coast Dental' })).toBeInTheDocument()
    await expect(canvas.getAllByRole('article').length).toBeGreaterThan(1)
    await expect(canvas.getByRole('button', { name: 'Send' })).toBeDisabled()
    const originalRequest = canvas.getByText('Original request')
    await expect(originalRequest).toBeInTheDocument()
    await userEvent.click(originalRequest)
    const options = originalRequest.closest('details')?.querySelectorAll('dl dd')
    await expect(options).toHaveLength(2)
    for (const option of options ?? []) await expect(option).toHaveTextContent(/\S/)
    await expect(canvas.getByRole('link', { name: 'https://example.test/treatment-notes' })).toHaveAttribute(
      'href',
      'https://example.test/treatment-notes',
    )
    await expect(canvas.getByRole('link', { name: 'Download treatment-plan.pdf' })).toHaveAttribute(
      'href',
      '/api/patient/inquiries/attachments/download?attachmentId=attachment-plan',
    )
  },
}

export const Closed: Story = {
  args: {
    detailView: closedPatientInquiryDetail,
    state: {
      ...activePatientInquiryState(),
      detail: { changeCursor: 'detail-closed', data: closedPatientInquiryDetail, status: 'ready' },
      selectedInquiryId: 'inquiry-ankara',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()
  },
}

export const ClinicOffboarded: Story = {
  args: {
    detailView: offboardedClinicPatientInquiryDetail,
    state: stateWithDetail(offboardedClinicPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-messaging-unavailable]')).toHaveAttribute('role', 'status')
    await expect(canvas.getAllByRole('article').length).toBeGreaterThan(0)
    await expect(canvas.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()
  },
}

const unavailableClinicDetail = {
  ...offboardedClinicPatientInquiryDetail,
  clinic: { displayName: null, id: null, messagingAvailable: false } as const,
}

export const ClinicUnavailable: Story = {
  args: {
    detailView: unavailableClinicDetail,
    state: {
      ...stateWithDetail(unavailableClinicDetail),
      queue: {
        data: {
          ...patientInquiryQueue,
          items: patientInquiryQueue.items.map((item) =>
            item.id === unavailableClinicDetail.id ? { ...item, clinic: unavailableClinicDetail.clinic } : item,
          ),
        },
        status: 'ready',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const conversation = within(canvasElement).getByRole('region', { name: 'Clinic unavailable' })
    const trigger = within(conversation).getByRole('button', { name: 'Report conversation' })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await expect(within(document.body).getByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const HardDeletedContent: Story = {
  args: {
    detailView: hardDeletedContentPatientInquiryDetail,
    state: {
      ...stateWithDetail(hardDeletedContentPatientInquiryDetail),
      queue: {
        data: {
          ...patientInquiryQueue,
          items: patientInquiryQueue.items.map((item) =>
            item.id === hardDeletedContentPatientInquiryDetail.id
              ? { ...item, interest: { label: 'Deleted inquiry' } }
              : item,
          ),
        },
        status: 'ready',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-attachment-state="hard-deleted"]')).toBeInTheDocument()
    await expect(canvasElement.querySelector('details[data-content-state="hard-deleted"]')).toBeInTheDocument()
    await expect(canvas.queryByText('treatment-plan.pdf')).not.toBeInTheDocument()
    await expect(canvas.queryByText('Dental implants')).not.toBeInTheDocument()
    await expect(canvasElement.querySelector('details dl')).not.toBeInTheDocument()
    await expect(canvas.queryByText('I would like to discuss dental implants.')).not.toBeInTheDocument()
    const deletedMessage = canvasElement.querySelector<HTMLElement>('article[data-content-state="hard-deleted"]')
    if (!deletedMessage) throw new Error('Expected the hard-deleted message placeholder.')
    await expect(within(deletedMessage).queryByRole('button', { name: /Message actions/u })).not.toBeInTheDocument()
  },
}

export const Empty: Story = {
  args: {
    detailView: undefined,
    mode: 'index',
    state: {
      ...createInitialPatientInquiriesState(),
      queue: {
        data: {
          changeCursor: 'queue-empty',
          counts: { all: 0, closed: 0, open: 0 },
          items: [],
          unchanged: false,
          unreadCount: 0,
        },
        status: 'ready',
      },
    },
  },
}

export const Loading: Story = {
  args: {
    detailView: undefined,
    mode: 'index',
    state: { ...createInitialPatientInquiriesState(), queue: { status: 'loading' } },
  },
}

export const LoadError: Story = {
  args: {
    detailView: undefined,
    mode: 'index',
    state: {
      ...createInitialPatientInquiriesState(),
      queue: { error: 'Check your connection and try again.', status: 'error' },
    },
  },
}

export const SendError: Story = {
  args: {
    state: {
      ...activePatientInquiryState(),
      composer: {
        error: 'Your message was not sent. Try again.',
        idempotencyKey: 'story-message-key',
        retryReady: true,
        sendStatus: 'error',
        text: 'Tuesday at 15:00 CET works for me.',
      },
    },
  },
}

export const Uploading: Story = {
  args: {
    state: {
      ...activePatientInquiryState(),
      composer: {
        file: new File(['synthetic xray'], 'dental-xray.jpg', { type: 'image/jpeg' }),
        sendStatus: 'uploading',
        text: 'Tuesday at 15:00 CET works for me.',
        uploadProgress: 50,
      },
    },
  },
}

export const InvalidAttachment: Story = {
  args: {
    state: {
      ...activePatientInquiryState(),
      composer: {
        file: new File(['synthetic archive'], 'full-scan.zip', { type: 'application/zip' }),
        fileError: 'Choose a PNG, JPEG, WebP or PDF file up to 5 MB.',
        sendStatus: 'idle',
        text: 'Tuesday at 15:00 CET works for me.',
      },
    },
  },
}

export const SessionLost: Story = {
  args: {
    detailView: undefined,
    mode: 'index',
    state: { ...createInitialPatientInquiriesState(), sessionEnded: true },
  },
}

export const Reopened: Story = {
  args: {
    detailView: reopenedPatientInquiryDetail,
    state: {
      ...activePatientInquiryState(),
      composer: { sendStatus: 'idle', text: 'My saved draft is still here.' },
      detail: { changeCursor: 'detail-reopened', data: reopenedPatientInquiryDetail, status: 'ready' },
      queue: { data: { ...patientInquiryQueue, changeCursor: 'queue-reopened' }, status: 'ready' },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-inquiry-event="reopened"]')).toHaveAttribute('role', 'status')
    await expect(within(canvasElement).getByRole('textbox', { name: 'Message' })).toHaveValue(
      'My saved draft is still here.',
    )
  },
}

export const Conflict: Story = {
  args: {
    state: {
      ...activePatientInquiryState(),
      composer: {
        error: 'The inquiry changed while you were replying.',
        idempotencyKey: 'story-conflict-key',
        retryReady: true,
        sendStatus: 'error',
        text: 'Please keep this draft.',
      },
    },
  },
}

export const Restricted: Story = {
  args: {
    detailView: restrictedPatientInquiryDetail,
    state: {
      ...activePatientInquiryState(),
      detail: { changeCursor: 'detail-restricted', data: restrictedPatientInquiryDetail, status: 'ready' },
      queue: {
        data: {
          ...patientInquiryQueue,
          items: patientInquiryQueue.items.map((item) =>
            item.id === restrictedPatientInquiryDetail.id
              ? { ...item, moderationBadge: { conversationRestricted: true } }
              : item,
          ),
        },
        status: 'ready',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-restriction-notice="self"]')).toHaveAttribute('role', 'status')
    await expect(canvasElement.querySelector('article[data-content-state="restricted"]')).toBeInTheDocument()
    await expect(canvas.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()
    await expect(canvas.getByRole('button', { name: 'Appeal decision' })).toBeInTheDocument()
  },
}

export const RestrictedAttachment: Story = {
  args: {
    detailView: restrictedAttachmentPatientInquiryDetail,
    state: stateWithDetail(restrictedAttachmentPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-attachment-state="restricted"]')).toBeInTheDocument()
    await expect(canvas.queryByText('treatment-plan.pdf')).not.toBeInTheDocument()
    await expect(canvas.queryByRole('link', { name: 'Download treatment-plan.pdf' })).not.toBeInTheDocument()
  },
}

export const IdentitySuspended: Story = {
  args: {
    detailView: identitySuspendedPatientInquiryDetail,
    state: stateWithDetail(identitySuspendedPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-restriction-notice="self"]')).toHaveAttribute('role', 'status')
    await expect(canvas.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()
    await expect(canvas.getByRole('button', { name: 'Appeal decision' })).toBeInTheDocument()
  },
}

export const OtherParticipantRestricted: Story = {
  args: {
    detailView: otherParticipantRestrictedPatientInquiryDetail,
    state: stateWithDetail(otherParticipantRestrictedPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-restriction-notice="other"]')).toHaveAttribute('role', 'status')
    await expect(canvas.queryByRole('button', { name: 'Appeal decision' })).not.toBeInTheDocument()
  },
}

export const AppealSubmitted: Story = {
  args: {
    detailView: appealSubmittedPatientInquiryDetail,
    state: stateWithDetail(appealSubmittedPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-appeal-submitted]')).toBeInTheDocument()
    await expect(canvas.queryByRole('button', { name: 'Appeal decision' })).not.toBeInTheDocument()
  },
}

export const RestrictionRestored: Story = {
  args: {
    detailView: restoredPatientInquiryDetail,
    state: stateWithDetail(restoredPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvasElement.querySelector('[data-inquiry-event="moderation-restored"]')).toHaveAttribute(
      'role',
      'status',
    )
    await expect(canvas.getByRole('textbox', { name: 'Message' })).toBeInTheDocument()
  },
}

export const ReportForm: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Report conversation' })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    const dialogElement = within(document.body).getByRole('dialog')
    const dialog = within(dialogElement)
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInTheDocument()
    await expect(dialog.getByText(/Izmir Coast Dental/u)).toBeInTheDocument()
    await expect(dialogElement).toHaveAccessibleDescription(/\S/)
    await expect(dialog.getByLabelText('Reason')).toHaveFocus()
    await userEvent.click(dialog.getByRole('button', { name: 'Submit report' }))
    await expect(dialog.getByLabelText('Reason')).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByLabelText('Reason')).toHaveFocus()
    await userEvent.selectOptions(dialog.getByLabelText('Reason'), 'privacy-concern')
    await expect(dialog.getByLabelText('Reason')).not.toHaveAttribute('aria-invalid', 'true')
    await userEvent.tab()
    await expect(dialog.getByLabelText('Additional details')).toHaveFocus()
    await userEvent.tab()
    await expect(dialogElement.contains(document.activeElement)).toBe(true)
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const AppealForm: Story = {
  args: {
    detailView: restrictedPatientInquiryDetail,
    state: stateWithDetail(restrictedPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Appeal decision' })
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    const dialogElement = within(document.body).getByRole('dialog')
    const dialog = within(dialogElement)
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInTheDocument()
    await expect(dialog.getByLabelText('Appeal')).toHaveFocus()
    await userEvent.click(dialog.getByRole('button', { name: 'Submit appeal' }))
    await expect(dialog.getByLabelText('Appeal')).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByLabelText('Appeal')).toHaveFocus()
    await userEvent.tab()
    await expect(dialogElement.contains(document.activeElement)).toBe(true)
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const ReportMessageForm: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getAllByRole('button', { name: /Message actions for Clinic message at/u })[0]
    if (!trigger) throw new Error('Expected message actions trigger.')
    await userEvent.click(trigger)
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Report message' }))
    const dialog = within(within(document.body).getByRole('dialog'))
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInTheDocument()
    await expect(dialog.getByText(/Dr\. Demir can review your scans/u)).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const ReportAttachmentForm: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const trigger = canvas.getByRole('button', { name: 'Attachment actions for treatment-plan.pdf' })
    await userEvent.click(trigger)
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Report attachment' }))
    const dialog = within(within(document.body).getByRole('dialog'))
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInTheDocument()
    await expect(dialog.getByText('treatment-plan.pdf')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect(trigger).toHaveFocus()
  },
}

export const LongOriginalRequest: Story = {
  args: {
    detailView: {
      ...activePatientInquiryDetail,
      originalRequest: {
        ...activePatientInquiryDetail.originalRequest,
        message: 'Synthetic long request. '.repeat(140),
      },
    },
    state: stateWithDetail({
      ...activePatientInquiryDetail,
      originalRequest: {
        ...activePatientInquiryDetail.originalRequest,
        message: 'Synthetic long request. '.repeat(140),
      },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const disclosure = canvas.getByText('Original request').closest('details')
    if (!(disclosure instanceof HTMLDetailsElement)) throw new Error('Expected original request disclosure.')
    await expect(disclosure.open).toBe(false)
    await expect(canvas.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  },
}

export const ReportErrorAnnouncement: Story = {
  args: {
    actions: {
      ...actions,
      submitReport: fn(async () => ({ error: 'Fixture report request 284 failed.', ok: false })),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Report conversation' }))
    const dialog = within(within(document.body).getByRole('dialog'))
    await userEvent.selectOptions(dialog.getByLabelText('Reason'), 'privacy-concern')
    await userEvent.click(dialog.getByRole('button', { name: 'Submit report' }))
    await expect(dialog.findByRole('alert')).resolves.toHaveTextContent('Fixture report request 284 failed.')
  },
}

export const AppealErrorAnnouncement: Story = {
  args: {
    actions: {
      ...actions,
      submitAppeal: fn(async () => ({ error: 'Fixture appeal request 562 failed.', ok: false })),
    },
    detailView: restrictedPatientInquiryDetail,
    state: stateWithDetail(restrictedPatientInquiryDetail),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Appeal decision' }))
    const dialog = within(within(document.body).getByRole('dialog'))
    await userEvent.type(dialog.getByLabelText('Appeal'), 'Synthetic appeal evidence.')
    await userEvent.click(dialog.getByRole('button', { name: 'Submit appeal' }))
    await expect(dialog.findByRole('alert')).resolves.toHaveTextContent('Fixture appeal request 562 failed.')
  },
}

export const ReportSuccess: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.getByRole('button', { name: 'Report conversation' }).click()
    const dialog = within(within(document.body).getByRole('dialog'))
    await userEvent.selectOptions(dialog.getByLabelText('Reason'), 'privacy-concern')
    await userEvent.click(dialog.getByRole('button', { name: 'Submit report' }))
    await expect(dialog.queryByLabelText('Reason')).not.toBeInTheDocument()
    const confirmation = dialog.getByRole('heading', { level: 2 })
    await expect(confirmation).toHaveFocus()
  },
}

export const AppealSuccess: Story = {
  render: () => <AppealSuccessHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Appeal decision' }))
    const dialog = within(within(document.body).getByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox', { name: 'Appeal' }), 'Synthetic appeal for review.')
    await userEvent.click(dialog.getByRole('button', { name: 'Submit appeal' }))
    const confirmation = await dialog.findByRole('heading', { name: 'Appeal submitted' })
    await expect(confirmation).toHaveFocus()
    await expect(canvas.queryByRole('button', { name: 'Appeal decision' })).not.toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }))
    const restrictionHeading = canvas.getByRole('heading', { name: 'Messaging in this conversation is restricted' })
    await waitFor(() => expect(restrictionHeading).toHaveFocus())
  },
}

export const DetailError: Story = {
  args: {
    detailView: undefined,
    state: {
      ...activePatientInquiryState(),
      detail: { error: 'Check your connection and try again.', status: 'error' },
    },
  },
}

export const ControllerFlow: Story = {
  render: () => <ControllerFlowHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const message = await canvas.findByRole('textbox', { name: 'Message' })
    await userEvent.type(message, 'Tuesday at 15:00 works.')
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }))
    await expect(canvas.findByText('Tuesday at 15:00 works.')).resolves.toBeInTheDocument()
  },
}

export const Active375: Story = withViewportStory(Active, 'public375', 'Active / 375')
export const Active320: Story = withViewportStory(Active, 'public320', 'Active / 320')
export const Active320Short: Story = withViewportStory(Active, 'public320Short', 'Active / 320 short')
export const Active375Short: Story = withViewportStory(Active, 'public375Short', 'Active / 375 short')
export const Active640: Story = withViewportStory(Active, 'public640', 'Active / 640')
export const Active768: Story = withViewportStory(Active, 'public768', 'Active / 768')
export const Active1024: Story = withViewportStory(Active, 'public1024', 'Active / 1024')
export const Active1280: Story = withViewportStory(Active, 'public1280', 'Active / 1280')
export const Closed375: Story = withViewportStory(Closed, 'public375', 'Closed / 375')
export const Closed1280: Story = withViewportStory(Closed, 'public1280', 'Closed / 1280')
export const LoadError375: Story = withViewportStory(LoadError, 'public375', 'Load error / 375')
export const SendError1280: Story = withViewportStory(SendError, 'public1280', 'Send error / 1280')
export const Uploading375: Story = withViewportStory(Uploading, 'public375', 'Uploading / 375')
export const InvalidAttachment1280: Story = withViewportStory(
  InvalidAttachment,
  'public1280',
  'Invalid attachment / 1280',
)
export const Restricted375: Story = withViewportStory(Restricted, 'public375', 'Restricted / 375')
export const Restricted1280: Story = withViewportStory(Restricted, 'public1280', 'Restricted / 1280')
