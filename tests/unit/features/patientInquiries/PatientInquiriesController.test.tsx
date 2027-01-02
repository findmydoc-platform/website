import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  InquiryDetailDTO,
  InquiryListItemDTO,
  InquiryTimelineItemDTO,
  PatientInquiryQueueDTO,
} from '@/features/inquiryCommunication/contracts'
import type { PreparationReceipt } from '@/features/inquiryPreparations/contracts'
import { PatientInquiriesApiError, type PatientInquiriesApi } from '@/features/patientInquiries/browserGateway'
import { renderToString } from 'react-dom/server'
import type { ComponentProps } from 'react'

import { patientInquiryStoryMessages } from '@/stories/fixtures/patientInquiryCopy'
import { PatientInquiriesController as RuntimePatientInquiriesController } from '@/features/patientInquiries/PatientInquiriesController.client'

function PatientInquiriesController(props: Omit<ComponentProps<typeof RuntimePatientInquiriesController>, 'messages'>) {
  return <RuntimePatientInquiriesController {...props} messages={patientInquiryStoryMessages[props.locale ?? 'en']} />
}

const item: InquiryListItemDTO = {
  binding: {
    canReply: true,
    conversationId: 'conversation-1',
    kind: 'patient',
    patient: { displayName: 'Synthetic Patient', id: 'patient-1' },
  },
  clinic: { displayName: 'Izmir Coast Dental', id: 'clinic-1', messagingAvailable: true },
  createdAt: '2026-08-24T08:00:00.000Z',
  handlingStatus: 'in_review',
  id: 'inquiry-1',
  interest: { label: 'Dental implants' },
  latestActivityKind: 'external-message',
  lastActivityAt: '2026-08-24T10:06:00.000Z',
  lifecycle: 'open',
  patientName: 'Synthetic Patient',
  preview: 'Would Tuesday work?',
  revision: 2,
  unread: { count: 1, isUnread: true },
}

const clinicReply = {
  actor: { displayName: 'Izmir Coast Dental', isCurrentActor: false, kind: 'clinic' },
  createdAt: '2026-08-24T10:06:00.000Z',
  id: 'message:1',
  kind: 'external-message',
  text: 'Would Tuesday work?',
} satisfies Extract<InquiryTimelineItemDTO, { kind: 'external-message' }>

const detail: InquiryDetailDTO = {
  ...item,
  actions: {
    canAddInternalNote: false,
    canChangeHandlingStatus: false,
    canChangeLifecycle: false,
    canMarkRead: true,
    canMarkUnread: false,
    canReply: true,
    canRevealContact: false,
    canView: true,
  },
  attachmentConstraints: {
    acceptedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
    maxFileBytes: 5 * 1024 * 1024,
    maxFilesPerMessage: 1,
  },
  contact: { mode: 'collapsed' },
  originalRequest: { message: 'I would like a treatment plan.' },
  timeline: [clinicReply],
}

const queue: PatientInquiryQueueDTO = {
  changeCursor: 'queue-1',
  counts: { all: 1, closed: 0, open: 1 },
  items: [item],
  unchanged: false,
  unreadCount: 1,
}

const pendingPreparation = {
  reference: '730dc63f-2998-47b6-bf13-350cf0e87494',
  authorizedAt: '2026-11-15T12:00:00.000Z',
  expiresAt: '2026-11-16T12:00:00.000Z',
  firstAttemptAt: '2026-11-15T12:01:00.000Z',
  attemptKey: '9c62f249-6343-4f4b-9eb3-6807b9d6cb1b',
  status: 'outcome-unknown',
  clinicName: 'Sample Clinic',
} satisfies PreparationReceipt

const submittedPreparation = {
  ...pendingPreparation,
  attemptKey: 'b6f44da6-d80e-41f3-8629-3c13be41e78d',
  status: 'submitted',
  inquiryId: '23',
} satisfies PreparationReceipt

const otherPreparation = {
  ...pendingPreparation,
  reference: 'a1f8832e-bd98-4a2d-b763-657897a99745',
  attemptKey: '7b236029-1561-411c-a688-bfbf289c942d',
  clinicName: 'Another Clinic',
}

const preparationPage = (...preparations: PreparationReceipt[]) => Response.json({ preparations, nextCursor: null })

function confirmationMessages() {
  const messages = structuredClone(patientInquiryStoryMessages.en)
  messages.website.inquiry.handoff!.sentAnnouncement = 'Confirmed for {clinic}.'
  return messages
}

const confirmations = () =>
  screen.getAllByRole('status').filter((status) => status.textContent?.startsWith('Confirmed for '))

const createApi = (overrides: Partial<PatientInquiriesApi> = {}): PatientInquiriesApi => ({
  appeal: vi.fn().mockResolvedValue({ submitted: true }),
  attachmentDownloadHref: (attachmentId) => `/download/${attachmentId}`,
  createDraft: vi.fn(),
  discardDraft: vi.fn().mockResolvedValue({ discarded: true }),
  finalizeDraft: vi.fn(),
  readDetail: vi.fn().mockResolvedValue({ changeCursor: 'detail-1', inquiry: detail, unchanged: false }),
  readQueue: vi.fn().mockResolvedValue(queue),
  report: vi.fn().mockResolvedValue({ received: true, reportId: 'case-1' }),
  sendMessage: vi.fn().mockResolvedValue({ inquiry: detail }),
  updateReadPosition: vi.fn().mockResolvedValue({ unread: { count: 0, isUnread: false } }),
  uploadDraft: vi.fn(),
  ...overrides,
})

const deferred = <Value,>() => {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

describe('PatientInquiriesController', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      window.setTimeout(() => callback(0), 0)
      return 1
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each(['doctor', 'treatment', 'pair'] as const)(
    'shows the %s correction on resume without retrying a held inquiry',
    async (field) => {
      const messages = structuredClone(patientInquiryStoryMessages.en)
      const handoff = messages.website.inquiry.handoff!
      handoff.name = 'Synthetic preparations'
      handoff[`${field}Unavailable`] = `Fix synthetic ${field}`
      const receipt = { ...pendingPreparation, status: 'selection-invalid' as const, field }
      const reads = vi.fn<typeof fetch>().mockResolvedValueOnce(preparationPage(receipt))
      vi.stubGlobal('fetch', reads)
      render(
        <RuntimePatientInquiriesController
          messages={messages}
          api={createApi()}
          loginHref="/login/patient"
          mode="index"
          initialPreparations={[]}
        />,
      )
      const preparations = within(await screen.findByRole('region', { name: handoff.name }))
      expect(preparations.getAllByRole('status').map((notice) => notice.textContent)).toContain(
        `Fix synthetic ${field}`,
      )
      expect(preparations.queryByRole('button')).toBeNull()
      expect(reads.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET'])
    },
  )

  it('keeps the submitted inquiry accessible when an earlier status check returns a retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const reads = vi.fn<typeof fetch>().mockImplementation(async () => preparationPage(pendingPreparation))
    vi.stubGlobal('fetch', reads)
    render(
      <PatientInquiriesController
        api={createApi()}
        loginHref="/login"
        mode="index"
        initialPreparations={[pendingPreparation]}
      />,
    )
    await act(async () => {
      await vi.runAllTimersAsync()
    })

    const late = deferred<Response>()
    reads.mockReturnValueOnce(late.promise).mockResolvedValueOnce(preparationPage(submittedPreparation))
    const handoff = patientInquiryStoryMessages.en.website.inquiry.handoff!
    const preparations = within(screen.getByRole('region', { name: handoff.name }))
    fireEvent.click(preparations.getByRole('button', { name: handoff.check }))
    await act(async () => {
      fireEvent(window, new Event('focus'))
    })
    expect(preparations.getByRole('link').getAttribute('href')).toBe('/en/patient/inquiries/23')

    await act(async () => {
      late.resolve(preparationPage({ ...pendingPreparation, status: 'try-again' }))
    })
    expect(preparations.getByRole('link').getAttribute('href')).toBe('/en/patient/inquiries/23')
    expect(preparations.queryByRole('button')).toBeNull()
  })

  it.each(['outcome-unknown', 'saved-not-sent'] as const)(
    'uses all confirmations from a follow-up read without checking or sending the %s inquiry again',
    async (status) => {
      const second =
        status === 'outcome-unknown'
          ? otherPreparation
          : { ...otherPreparation, status, firstAttemptAt: undefined, attemptKey: undefined }
      const confirmed = { ...otherPreparation, status: 'submitted' as const, inquiryId: '80' }
      const reads = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(preparationPage(pendingPreparation, second))
        .mockResolvedValueOnce(preparationPage(submittedPreparation, confirmed))
        .mockReturnValue(deferred<Response>().promise)
      vi.stubGlobal('fetch', reads)
      const messages = confirmationMessages()
      render(
        <RuntimePatientInquiriesController
          api={createApi()}
          loginHref="/login"
          mode="index"
          messages={messages}
          initialPreparations={[pendingPreparation, second]}
        />,
      )

      const region = within(screen.getByRole('region', { name: messages.website.inquiry.handoff!.name }))
      expect((await region.findAllByRole('link')).map((link) => link.getAttribute('href'))).toEqual([
        '/en/patient/inquiries/23',
        '/en/patient/inquiries/80',
      ])
      expect(reads.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'GET'])
      expect(confirmations().map((status) => status.textContent)).toEqual([
        'Confirmed for Sample Clinic. Confirmed for Another Clinic.',
      ])
    },
  )

  it('clears the failed retry when another status check confirms delivery before the list refreshes', async () => {
    const failed = { ...pendingPreparation, status: 'try-again' as const }
    const followUp = deferred<Response>()
    const reads = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(preparationPage(failed, otherPreparation))
      .mockReturnValueOnce(followUp.promise)
      .mockImplementationOnce(async (_, init) =>
        Response.json({ ...failed, attemptKey: JSON.parse(String(init?.body)).attemptKey }),
      )
    vi.stubGlobal('fetch', reads)
    const readQueue = vi.fn().mockResolvedValueOnce(queue).mockReturnValue(deferred<PatientInquiryQueueDTO>().promise)
    render(
      <PatientInquiriesController
        api={createApi({ readQueue })}
        loginHref="/login"
        mode="index"
        initialPreparations={[failed, otherPreparation]}
      />,
    )

    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2))
    const handoff = patientInquiryStoryMessages.en.website.inquiry.handoff!
    const region = within(screen.getByRole('region', { name: handoff.name }))
    fireEvent.click(region.getByRole('button', { name: handoff.retry }))
    expect(await region.findByRole('alert')).toBeTruthy()

    await act(async () => {
      followUp.resolve(
        preparationPage(submittedPreparation, { ...otherPreparation, status: 'submitted', inquiryId: '80' }),
      )
    })
    expect(region.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/en/patient/inquiries/23',
      '/en/patient/inquiries/80',
    ])
    expect(region.queryByRole('alert')).toBeNull()
    expect(region.queryByRole('button', { name: handoff.retry })).toBeNull()
  })

  it('announces all simultaneous confirmations together and only new confirmations later', async () => {
    const messages = confirmationMessages()
    const middle = {
      ...pendingPreparation,
      reference: '66eecf1f-e7ea-4041-84e4-7cee23658a56',
      attemptKey: '86cec91a-f97c-45e8-8049-d2c11eff095b',
      clinicName: 'Middle Clinic',
    }
    const last = { ...otherPreparation, status: 'submitted' as const, inquiryId: '80' }
    const middleRead = deferred<Response>()
    const reads = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(preparationPage(submittedPreparation, middle, last))
      .mockReturnValueOnce(middleRead.promise)
    vi.stubGlobal('fetch', reads)
    render(
      <RuntimePatientInquiriesController
        api={createApi()}
        loginHref="/login"
        mode="index"
        messages={messages}
        initialPreparations={[pendingPreparation, middle, otherPreparation]}
      />,
    )

    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2))
    expect(confirmations().map((status) => status.textContent)).toEqual([
      'Confirmed for Sample Clinic. Confirmed for Another Clinic.',
    ])

    await act(async () => {
      middleRead.resolve(
        preparationPage(submittedPreparation, { ...middle, status: 'submitted', inquiryId: '42' }, last),
      )
    })
    expect(confirmations().map((status) => status.textContent)).toEqual(['Confirmed for Middle Clinic.'])
  })

  it('updates the same live region for consecutive confirmations with identical clinic names', async () => {
    const second = { ...otherPreparation, clinicName: pendingPreparation.clinicName }
    const confirmed = { ...second, status: 'submitted' as const, inquiryId: '80' }
    const followUp = deferred<Response>()
    const lateFocus = deferred<Response>()
    const reads = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(preparationPage(submittedPreparation, second))
      .mockReturnValueOnce(followUp.promise)
      .mockReturnValueOnce(lateFocus.promise)
    vi.stubGlobal('fetch', reads)
    render(
      <RuntimePatientInquiriesController
        api={createApi()}
        loginHref="/login"
        mode="index"
        messages={confirmationMessages()}
        initialPreparations={[pendingPreparation, second]}
      />,
    )

    await waitFor(() => expect(confirmations()).toHaveLength(1))
    const region = confirmations()[0]!
    expect(region.textContent).toBe('Confirmed for Sample Clinic.')
    fireEvent(window, new Event('focus'))
    expect(reads).toHaveBeenCalledTimes(3)
    const onChange = vi.fn()
    const observer = new MutationObserver(onChange)
    observer.observe(region, { childList: true, characterData: true, subtree: true })
    try {
      await act(async () => {
        followUp.resolve(preparationPage(submittedPreparation, confirmed))
      })
      expect(confirmations()).toHaveLength(1)
      expect(confirmations()[0]).toBe(region)
      expect(region.textContent).toBe('Confirmed for Sample Clinic.')
      expect(onChange).toHaveBeenCalledOnce()

      await act(async () => lateFocus.resolve(preparationPage(submittedPreparation, confirmed)))
      expect(confirmations()).toHaveLength(1)
      expect(confirmations()[0]).toBe(region)
      expect(onChange).toHaveBeenCalledOnce()
    } finally {
      observer.disconnect()
    }
  })

  it.each(['focus', 'initial'])(
    'protects a confirmed inquiry from a stale %s response while the first inquiry is still pending',
    async (staleRead) => {
      const initialRead = deferred<Response>()
      const focusRead = deferred<Response>()
      const firstStatus = deferred<Response>()
      const reads = vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(initialRead.promise)
        .mockReturnValueOnce(focusRead.promise)
        .mockReturnValueOnce(firstStatus.promise)
      vi.stubGlobal('fetch', reads)
      render(
        <PatientInquiriesController
          api={createApi()}
          loginHref="/login"
          mode="index"
          initialPreparations={[otherPreparation, pendingPreparation]}
        />,
      )
      await waitFor(() => expect(reads).toHaveBeenCalledOnce())
      fireEvent(window, new Event('focus'))
      const [current, late] = staleRead === 'focus' ? [initialRead, focusRead] : [focusRead, initialRead]
      await act(async () => current.resolve(preparationPage(otherPreparation, submittedPreparation)))
      const handoff = patientInquiryStoryMessages.en.website.inquiry.handoff!
      const preparations = within(screen.getByRole('region', { name: handoff.name }))
      const links = () => preparations.getAllByRole('link').map((link) => link.getAttribute('href'))
      expect(links()).toEqual(['/en/patient/inquiries/23'])

      await act(async () => {
        late.resolve(preparationPage(otherPreparation, { ...pendingPreparation, status: 'try-again' }))
      })
      expect(links()).toEqual(['/en/patient/inquiries/23'])
      expect(preparations.queryByRole('button', { name: handoff.retry })).toBeNull()

      await act(async () => {
        const confirmed = { ...otherPreparation, status: 'submitted' as const, inquiryId: '80' }
        firstStatus.resolve(preparationPage(confirmed, submittedPreparation))
      })
      expect(links()).toEqual(['/en/patient/inquiries/80', '/en/patient/inquiries/23'])
    },
  )

  it('keeps inbox links available after resuming an empty draft list without restarting the load', async () => {
    const api = createApi()
    const reads = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ preparations: [], nextCursor: null }))
      .mockReturnValue(deferred<Response>().promise)
    vi.stubGlobal('fetch', reads)
    render(<PatientInquiriesController api={api} loginHref="/login/patient" mode="index" initialPreparations={[]} />)
    const link = await screen.findByRole('link', { name: /Izmir Coast Dental/ })
    expect(link.getAttribute('href')).toBe('/en/patient/inquiries/inquiry-1')
    expect(reads).toHaveBeenCalledTimes(1)
    expect(api.readQueue).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['de', 'Synthetic German treatment'],
    ['en', 'Synthetic English treatment'],
  ] as const)('shows the %s treatment name in both the list and detail', async (locale, expected) => {
    const localizedInterest = {
      interest: {
        kind: 'treatment',
        labels: { de: 'Synthetic German treatment', en: 'Synthetic English treatment' },
      },
    } as const
    const api = createApi({
      readDetail: vi.fn().mockResolvedValue({
        changeCursor: 'detail-1',
        inquiry: { ...detail, patientPresentation: localizedInterest },
        unchanged: false,
      }),
      readQueue: vi.fn().mockResolvedValue({
        ...queue,
        items: [{ ...item, patientPresentation: localizedInterest }],
      }),
    })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId={item.id}
        locale={locale}
        loginHref="/login/patient"
        mode="detail"
      />,
    )

    await waitFor(() => expect(screen.getAllByText(expected, { exact: true })).toHaveLength(2))
    expect(screen.queryByText(item.interest.label, { exact: true })).toBeNull()
  })

  it('uses the selected route locale and revision for server output and post-navigation interaction', async () => {
    const listMessages = structuredClone(patientInquiryStoryMessages.de)
    const detailMessages = structuredClone(patientInquiryStoryMessages.en)
    listMessages.website.inquiry.inbox.queue.loading = 'Fixture list loading DE A'
    const { inbox } = detailMessages.website.inquiry
    if (!('conversation' in inbox)) throw new Error('Expected the detail fixture to provide conversation copy')
    inbox.conversation.composer = 'Fixture composer EN B'
    detailMessages.website.inquiry.inbox.error.attachment = 'Fixture invalid attachment EN B'

    const api = createApi()
    const index = (
      <RuntimePatientInquiriesController
        api={api}
        locale="de"
        loginHref="/login/patient"
        messages={listMessages}
        mode="index"
      />
    )
    expect(renderToString(index)).toContain('Fixture list loading DE A')
    const view = render(index)
    const link = await screen.findByRole('link', { name: /Izmir Coast Dental/ })
    expect(link.getAttribute('href')).toBe('/patient/inquiries/inquiry-1')
    view.unmount()

    render(
      <RuntimePatientInquiriesController
        api={api}
        initialInquiryId={item.id}
        locale="en"
        loginHref="/en/login/patient"
        messages={detailMessages}
        mode="detail"
      />,
    )
    const composer = await screen.findByRole('textbox', { name: 'Fixture composer EN B' })
    expect(composer).toBeTruthy()
    const input = document.querySelector('input[type="file"]')
    expect(input).not.toBeNull()
    fireEvent.change(input!, { target: { files: [new File(['fixture'], 'invalid.txt', { type: 'text/plain' })] } })
    expect(await screen.findByText('Fixture invalid attachment EN B')).toBeTruthy()
    expect(screen.queryByText('Fixture list loading DE A')).toBeNull()
  })

  it('retains the canonical treatment name for an older inquiry response in German', async () => {
    render(
      <PatientInquiriesController
        api={createApi()}
        initialInquiryId={item.id}
        locale="de"
        loginHref="/login/patient"
        mode="detail"
      />,
    )

    await waitFor(() => expect(screen.getAllByText(item.interest.label, { exact: true })).toHaveLength(2))
  })

  it('keeps surrounding punctuation outside chat links and preserves the message text', async () => {
    const appointment = 'https://example.test/appointment'
    const hours = 'https://example.test/guide/Hours_(clinic)'
    const estimate = 'https://example.test/fees%2E?currency=EUR%2CGBP&year=2026#estimate%21'
    const message = `See ${appointment}. Hours (${hours}). Estimate: <${estimate}>`
    const api = createApi({
      readDetail: vi.fn().mockResolvedValue({
        changeCursor: 'detail-1',
        inquiry: { ...detail, timeline: [{ ...clinicReply, text: message }] },
        unchanged: false,
      }),
    })

    render(<PatientInquiriesController api={api} initialInquiryId={item.id} loginHref="/login/patient" mode="detail" />)

    const appointmentLink = await screen.findByRole('link', { name: appointment })
    expect(appointmentLink.getAttribute('href')).toBe(appointment)
    expect(screen.getByRole('link', { name: hours }).getAttribute('href')).toBe(hours)
    expect(screen.getByRole('link', { name: estimate }).getAttribute('href')).toBe(estimate)
    expect(appointmentLink.closest('p')?.textContent).toBe(message)
  })

  const download = 'https://example.test/download?token=abc!'

  it.each([
    ['a URL-only message', download],
    ['a URL-only line', `Download your results\r\n  ${download}\r\nContact us if you need help.`],
    ['an angle-delimited URL', `Download your results at <${download}>.`],
  ])('preserves terminal URL punctuation in %s', async (_context, message) => {
    const api = createApi({
      readDetail: vi.fn().mockResolvedValue({
        changeCursor: 'detail-1',
        inquiry: { ...detail, timeline: [{ ...clinicReply, text: message }] },
        unchanged: false,
      }),
    })

    render(<PatientInquiriesController api={api} initialInquiryId={item.id} loginHref="/login/patient" mode="detail" />)

    const link = await screen.findByRole('link', { name: download })
    expect(link.getAttribute('href')).toBe(download)
    expect(link.closest('p')?.textContent).toBe(message)
  })

  it('marks an explicit deep link read once and never repeats the write during polling', async () => {
    const api = createApi()

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
        pollIntervalMs={20}
      />,
    )

    await screen.findAllByText('Would Tuesday work?')
    await waitFor(() => expect(vi.mocked(api.readQueue).mock.calls.length).toBeGreaterThanOrEqual(2))

    expect(vi.mocked(api.readDetail).mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(api.updateReadPosition).toHaveBeenCalledTimes(1)
    expect(api.updateReadPosition).toHaveBeenCalledWith({
      activityId: 'message:1',
      inquiryId: 'inquiry-1',
      mode: 'read',
    })
  })

  it('scrolls to the first unread reply even if the read confirmation commits before the frame', async () => {
    const frames = new Map<number, FrameRequestCallback>()
    let frameId = 0
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++frameId, callback)
      return frameId
    })
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id)
    })
    try {
      const receipt = deferred<Awaited<ReturnType<PatientInquiriesApi['updateReadPosition']>>>()
      const api = createApi({ updateReadPosition: vi.fn(() => receipt.promise) })
      const { container } = render(
        <PatientInquiriesController api={api} initialInquiryId={item.id} loginHref="/login/patient" mode="detail" />,
      )

      await screen.findAllByText(clinicReply.text)
      await waitFor(() => expect(api.updateReadPosition).toHaveBeenCalledOnce())
      const unreadReply = container.querySelector<HTMLElement>('[data-first-unread="true"]')!
      const scrollToReply = vi.fn()
      unreadReply.scrollIntoView = scrollToReply

      await act(async () => receipt.resolve({ unread: { count: 0, isUnread: false } }))
      expect(container.querySelector('[data-first-unread="true"]')).toBeNull()
      expect(scrollToReply).not.toHaveBeenCalled()

      act(() => {
        for (const callback of [...frames.values()]) callback(0)
      })
      expect(scrollToReply).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    } finally {
      requestFrame.mockRestore()
      cancelFrame.mockRestore()
    }
  })

  it('refreshes the visible inbox and conversation on reconnect without marking new replies read', async () => {
    const receivedReply = { ...clinicReply, id: 'message:2', text: 'Thursday is now available.' }
    const updatedPreview = 'New reply after reconnect'
    const api = createApi({
      readQueue: vi
        .fn()
        .mockResolvedValueOnce(queue)
        .mockResolvedValue({ ...queue, changeCursor: 'queue-2', items: [{ ...item, preview: updatedPreview }] }),
      readDetail: vi
        .fn()
        .mockResolvedValueOnce({ changeCursor: 'detail-1', inquiry: detail, unchanged: false })
        .mockResolvedValue({
          changeCursor: 'detail-2',
          inquiry: { ...detail, revision: 3, timeline: [clinicReply, receivedReply] },
          unchanged: false,
        }),
    })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient"
        mode="detail"
        pollIntervalMs={60_000}
      />,
    )

    await screen.findAllByText('Would Tuesday work?')
    await waitFor(() => expect(api.updateReadPosition).toHaveBeenCalledTimes(1))

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    fireEvent(window, new Event('online'))
    expect(api.readQueue).toHaveBeenCalledTimes(1)
    expect(api.readDetail).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    fireEvent(window, new Event('online'))

    expect(await screen.findByText(updatedPreview)).toBeTruthy()
    expect(await screen.findByText(receivedReply.text)).toBeTruthy()
    expect(api.updateReadPosition).toHaveBeenCalledTimes(1)
    expect(api.sendMessage).not.toHaveBeenCalled()
  })

  it('does not let a late queue poll overwrite a newer queue snapshot', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const firstQueue = deferred<PatientInquiryQueueDTO>()
    const newerItem = { ...item, clinic: { displayName: 'Newer Synthetic Clinic', id: 'clinic-2' } }
    const readQueue = vi
      .fn()
      .mockImplementationOnce(() => firstQueue.promise)
      .mockResolvedValue({ ...queue, changeCursor: 'queue-2', items: [newerItem] })
    const api = createApi({ readQueue })

    render(
      <PatientInquiriesController
        api={api}
        loginHref="/login/patient?next=%2Fpatient%2Finquiries"
        mode="index"
        pollIntervalMs={20}
      />,
    )

    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(readQueue).toHaveBeenCalledOnce()
    await act(async () => vi.advanceTimersByTimeAsync(20))
    expect(readQueue).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Newer Synthetic Clinic')).toBeTruthy()
    await act(async () => firstQueue.resolve(queue))

    expect(screen.queryByText('Izmir Coast Dental')).toBeNull()
    expect(screen.getByText('Newer Synthetic Clinic')).toBeTruthy()
  })

  it('treats the filter as part of the queue snapshot identity', async () => {
    const closedItem = {
      ...item,
      id: 'inquiry-closed',
      lifecycle: 'closed' as const,
      preview: 'Synthetic closed thread 761',
    }
    const readQueue = vi
      .fn()
      .mockResolvedValueOnce(queue)
      .mockResolvedValueOnce({
        ...queue,
        changeCursor: queue.changeCursor,
        counts: { all: 2, closed: 1, open: 1 },
        items: [closedItem],
      })
    const api = createApi({ readQueue })

    render(<PatientInquiriesController api={api} loginHref="/login" mode="index" />)
    await screen.findByText('Would Tuesday work?')
    fireEvent.click(screen.getByRole('button', { name: /Closed/u }))

    expect(await screen.findByText('Synthetic closed thread 761')).toBeTruthy()
    expect(screen.queryByText('Would Tuesday work?')).toBeNull()
    expect(readQueue).toHaveBeenLastCalledWith({ lifecycle: 'closed', limit: 25 })
  })

  it('does not let a late detail poll overwrite a newer conversation snapshot', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const firstDetail = deferred<Awaited<ReturnType<PatientInquiriesApi['readDetail']>>>()
    const newerDetail = {
      ...detail,
      timeline: [{ ...clinicReply, id: 'message-2', text: 'Newer synthetic reply.' }],
    }
    const readDetail = vi
      .fn()
      .mockImplementationOnce(() => firstDetail.promise)
      .mockResolvedValue({ changeCursor: 'detail-2', inquiry: newerDetail, unchanged: false })
    const api = createApi({ readDetail })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
        pollIntervalMs={20}
      />,
    )

    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(readDetail).toHaveBeenCalledOnce()
    await act(async () => vi.advanceTimersByTimeAsync(20))
    expect(readDetail).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Newer synthetic reply.')).toBeTruthy()
    await act(async () => {
      firstDetail.resolve({
        changeCursor: 'detail-1',
        inquiry: {
          ...detail,
          timeline: [{ ...clinicReply, id: 'message-old', text: 'Older synthetic reply.' }],
        },
        unchanged: false,
      })
    })

    expect(screen.queryByText('Older synthetic reply.')).toBeNull()
    expect(screen.getByText('Newer synthetic reply.')).toBeTruthy()
  })

  it('keeps the conversation and draft visible after a refresh fails, then clears the error after retry', async () => {
    const readDetail = vi
      .fn<PatientInquiriesApi['readDetail']>()
      .mockResolvedValueOnce({ changeCursor: 'detail-1', inquiry: detail, unchanged: false })
      .mockRejectedValueOnce(new Error('Synthetic conversation connection failure'))
      .mockResolvedValueOnce({ changeCursor: 'detail-1', inquiry: detail, unchanged: true })
    const api = createApi({ readDetail })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId={detail.id}
        loginHref="/login"
        mode="detail"
        pollIntervalMs={60_000}
      />,
    )

    const message = (await screen.findByRole('textbox', { name: 'Message' })) as HTMLTextAreaElement
    const conversation = screen.getByRole('region', { name: /Izmir Coast Dental/u })
    const heading = screen.getByRole('heading', { name: 'Izmir Coast Dental' })
    fireEvent.change(message, { target: { value: 'A draft to keep.' } })
    message.focus()

    fireEvent(window, new Event('focus'))

    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(screen.getByRole('alert').textContent).toBeTruthy()
    expect(conversation.textContent).toContain(clinicReply.text)
    expect(document.activeElement).toBe(message)
    expect(message.value).toBe('A draft to keep.')

    retry.focus()
    fireEvent.click(retry, { detail: 0 })

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(document.activeElement).toBe(heading)
    expect(conversation.textContent).toContain(clinicReply.text)
    expect(message.value).toBe('A draft to keep.')
    expect(readDetail).toHaveBeenLastCalledWith({
      inquiryId: detail.id,
      knownChangeCursor: 'detail-1',
      knownRevision: detail.revision,
    })
    expect(readDetail).toHaveBeenCalledTimes(3)
    expect(api.updateReadPosition).toHaveBeenCalledTimes(1)
    expect(api.sendMessage).not.toHaveBeenCalled()
  })

  it('purges private state and shows the exact login return target after session loss', async () => {
    const api = createApi({
      readQueue: vi.fn().mockRejectedValue(new PatientInquiriesApiError({ code: 'INQUIRY_UNAUTHORIZED', status: 401 })),
    })

    render(<PatientInquiriesController api={api} loginHref="/login/patient?next=%2Fpatient%2Finquiries" mode="index" />)

    const heading = await screen.findByRole('heading', { name: 'Your session has ended' })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(
      '/login/patient?next=%2Fpatient%2Finquiries',
    )
    expect(screen.queryByText('Izmir Coast Dental')).toBeNull()
  })

  it('does not expose the composer when the server denies reply permission', async () => {
    const replyDeniedDetail = {
      ...detail,
      actions: { ...detail.actions, canReply: false },
    }
    const sendMessage = vi.fn()
    const api = createApi({
      readDetail: vi
        .fn()
        .mockResolvedValue({ changeCursor: 'detail-denied', inquiry: replyDeniedDetail, unchanged: false }),
      sendMessage,
    })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
      />,
    )

    expect(await screen.findByRole('heading', { name: item.clinic.displayName })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull()
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it.each([
    {
      locale: 'en',
      trigger: 'Report conversation',
      reason: 'Reason',
      details: 'Additional details',
      submit: 'Submit report',
    },
    {
      locale: 'de',
      trigger: 'Konversation melden',
      reason: 'Grund',
      details: 'Weitere Angaben',
      submit: 'Meldung absenden',
    },
  ] as const)(
    'submits a conversation report, handles errors, and focuses the receipt in $locale',
    async ({ locale, trigger, reason, details, submit }) => {
      const report = vi
        .fn()
        .mockRejectedValueOnce(new Error('Synthetic reporting failure'))
        .mockResolvedValue({ received: true, reportId: 'case-1' })
      const api = createApi({ report })

      render(
        <PatientInquiriesController
          api={api}
          initialInquiryId="inquiry-1"
          loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
          mode="detail"
          locale={locale}
        />,
      )

      await screen.findAllByText('Would Tuesday work?')
      fireEvent.click(screen.getByRole('button', { name: trigger }))
      const reasonField = screen.getByRole('combobox', { name: reason })
      fireEvent.click(screen.getByRole('button', { name: submit }))
      expect(reasonField.getAttribute('aria-invalid')).toBe('true')
      expect(document.activeElement).toBe(reasonField)
      expect(report).not.toHaveBeenCalled()
      fireEvent.change(reasonField, {
        target: { value: 'privacy-concern' },
      })
      fireEvent.change(screen.getByRole('textbox', { name: details }), {
        target: { value: 'Synthetic wrong-recipient report.' },
      })
      fireEvent.click(screen.getByRole('button', { name: submit }))

      const alert = await screen.findByRole('alert')
      expect(alert.textContent?.trim()).toBeTruthy()
      expect((screen.getByRole('textbox', { name: details }) as HTMLTextAreaElement).value).toBe(
        'Synthetic wrong-recipient report.',
      )
      fireEvent.click(screen.getByRole('button', { name: submit }))
      await waitFor(() => expect(report).toHaveBeenCalledTimes(2))
      expect(report).toHaveBeenCalledWith(
        expect.objectContaining({
          category: 'privacy-concern',
          description: 'Synthetic wrong-recipient report.',
          idempotencyKey: expect.stringMatching(/\S{8,}/u),
          inquiryId: 'inquiry-1',
          targetId: 'conversation-1',
          targetType: 'conversation',
        }),
      )
      const dialog = screen.getByRole('dialog')
      await waitFor(() => expect(dialog.querySelector('form')).toBeNull())
      const confirmation = dialog.querySelector('h2')
      await waitFor(() => expect(document.activeElement).toBe(confirmation))
    },
  )

  it('reuses a failed report key only while the report content is unchanged', async () => {
    const report = vi.fn().mockRejectedValue(new Error('synthetic report failure'))
    const api = createApi({ report })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
      />,
    )

    await screen.findAllByText('Would Tuesday work?')
    fireEvent.click(screen.getByRole('button', { name: 'Report conversation' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), {
      target: { value: 'privacy-concern' },
    })
    const details = screen.getByRole('textbox', { name: 'Additional details' })
    fireEvent.change(details, { target: { value: 'Synthetic retry report.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
    await waitFor(() => expect(report).toHaveBeenCalledTimes(1))
    const firstKey = report.mock.calls[0]?.[0].idempotencyKey

    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
    await waitFor(() => expect(report).toHaveBeenCalledTimes(2))
    expect(report.mock.calls[1]?.[0].idempotencyKey).toBe(firstKey)

    fireEvent.change(details, { target: { value: 'Synthetic edited retry report.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))
    await waitFor(() => expect(report).toHaveBeenCalledTimes(3))
    expect(report.mock.calls[2]?.[0].idempotencyKey).not.toBe(firstKey)
  })

  it('reports message and attachment targets with their exact identifiers', async () => {
    const report = vi.fn().mockResolvedValue({ received: true, reportId: 'report-1' })
    const detailWithAttachment: InquiryDetailDTO = {
      ...detail,
      timeline: [
        {
          ...clinicReply,
          attachment: {
            fileName: 'synthetic-plan.pdf',
            id: 'attachment-1',
            mimeType: 'application/pdf',
            sizeBytes: 2048,
          },
        },
      ],
    }
    const api = createApi({
      readDetail: vi.fn().mockResolvedValue({
        changeCursor: 'detail-with-attachment',
        inquiry: detailWithAttachment,
        unchanged: false,
      }),
      report,
    })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
      />,
    )

    await screen.findByText('synthetic-plan.pdf')
    fireEvent.pointerDown(screen.getByRole('button', { name: /Message actions for Clinic message at/u }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Report message' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: 'privacy-concern' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith(
        expect.objectContaining({ inquiryId: 'inquiry-1', targetId: 'message:1', targetType: 'message' }),
      ),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Attachment actions for synthetic-plan.pdf' }), {
      button: 0,
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Report attachment' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: 'privacy-concern' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }))

    await waitFor(() =>
      expect(report).toHaveBeenLastCalledWith(
        expect.objectContaining({ inquiryId: 'inquiry-1', targetId: 'attachment-1', targetType: 'attachment' }),
      ),
    )
  })

  it.each([
    { locale: 'en', trigger: 'Appeal decision', field: 'Appeal', submit: 'Submit appeal', done: 'Done' },
    { locale: 'de', trigger: 'Einspruch einlegen', field: 'Einspruch', submit: 'Einspruch einreichen', done: 'Fertig' },
  ] as const)(
    'submits the one available appeal and refreshes the server projection in $locale',
    async ({ locale, trigger, field, submit, done }) => {
      const restrictedDetail: InquiryDetailDTO = {
        ...detail,
        actions: { ...detail.actions, canReply: false },
        binding: { ...detail.binding, canReply: false },
        moderation: {
          conversation: {
            appeal: { caseId: 'case-1', state: 'available' },
            category: 'privacy-concern',
            isCurrentActorAffected: true,
            state: 'restricted',
          },
          identity: { state: 'available' },
        },
      }
      const appeal = vi.fn().mockResolvedValue({ submitted: true })
      const appealSubmittedDetail: InquiryDetailDTO = {
        ...restrictedDetail,
        moderation: {
          conversation: {
            appeal: { caseId: 'case-1', state: 'submitted' },
            category: 'privacy-concern',
            isCurrentActorAffected: true,
            state: 'restricted',
          },
          identity: { state: 'available' },
        },
      }
      const readDetail = vi
        .fn()
        .mockResolvedValueOnce({
          changeCursor: 'detail-restricted',
          inquiry: restrictedDetail,
          unchanged: false,
        })
        .mockResolvedValue({
          changeCursor: 'detail-appeal-submitted',
          inquiry: appealSubmittedDetail,
          unchanged: false,
        })
      const api = createApi({ appeal, readDetail })

      render(
        <PatientInquiriesController
          api={api}
          initialInquiryId="inquiry-1"
          loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
          mode="detail"
          locale={locale}
        />,
      )

      const appealButton = await screen.findByRole('button', { name: trigger })
      const restrictionHeading = appealButton.closest('[role=status]')?.querySelector('h3')
      expect(restrictionHeading).toBeTruthy()
      fireEvent.click(appealButton)
      fireEvent.change(screen.getByRole('textbox', { name: field }), {
        target: { value: 'Synthetic appeal for review.' },
      })
      fireEvent.click(screen.getByRole('button', { name: submit }))

      await waitFor(() =>
        expect(appeal).toHaveBeenCalledWith({ caseId: 'case-1', text: 'Synthetic appeal for review.' }),
      )
      expect(readDetail.mock.calls.length).toBeGreaterThanOrEqual(2)
      const dialog = screen.getByRole('dialog')
      await waitFor(() => expect(dialog.querySelector('form')).toBeNull())
      const confirmation = dialog.querySelector('h2')
      await waitFor(() => expect(document.activeElement).toBe(confirmation))
      expect(screen.queryByRole('button', { name: trigger })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: done }))
      await waitFor(() => expect(document.activeElement).toBe(restrictionHeading))
    },
  )

  it('refreshes first after an ambiguous send and retries only explicitly with the same key', async () => {
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(
        new PatientInquiriesApiError({
          ambiguous: true,
          code: 'INQUIRY_SERVICE_UNAVAILABLE',
          status: 0,
        }),
      )
      .mockResolvedValueOnce({ inquiry: { ...detail, revision: 3 } })
    const readDetail = vi
      .fn()
      .mockResolvedValueOnce({ changeCursor: 'detail-1', inquiry: detail, unchanged: false })
      .mockResolvedValueOnce({ changeCursor: 'detail-2', inquiry: detail, unchanged: false })
    const api = createApi({ readDetail, sendMessage })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
      />,
    )

    await screen.findAllByText('Would Tuesday work?')
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: 'Tuesday works.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(readDetail).toHaveBeenCalledTimes(2))
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect((retry as HTMLButtonElement).disabled).toBe(false)
    expect(sendMessage).toHaveBeenCalledTimes(1)

    retry.focus()
    fireEvent.click(retry, { detail: 0 })
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Message' })))

    const firstKey = sendMessage.mock.calls[0]?.[0].idempotencyKey
    expect(sendMessage.mock.calls[1]?.[0].idempotencyKey).toBe(firstKey)
    expect(firstKey).toMatch(/\S{8,}/u)
  })

  it('returns keyboard focus to the message when the failed draft is discarded', async () => {
    const api = createApi({ sendMessage: vi.fn().mockRejectedValue(new Error('Synthetic send failure')) })
    render(<PatientInquiriesController api={api} initialInquiryId="inquiry-1" loginHref="/login" mode="detail" />)

    const message = await screen.findByRole('textbox', { name: 'Message' })
    fireEvent.change(message, { target: { value: 'Tuesday works.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    const discard = await screen.findByRole('button', { name: 'Discard draft' })
    discard.focus()
    fireEvent.click(discard, { detail: 0 })
    expect(document.activeElement).toBe(message)
    expect((message as HTMLTextAreaElement).value).toBe('')
    expect(screen.queryByRole('button', { name: 'Discard draft' })).toBeNull()
  })

  it('announces empty results and errors and keeps a keyboard retry inside the list', async () => {
    const readQueue = vi
      .fn()
      .mockResolvedValueOnce(queue)
      .mockResolvedValueOnce({ ...queue, changeCursor: 'empty', items: [] })
      .mockRejectedValueOnce(new Error('Synthetic queue failure'))
      .mockResolvedValueOnce(queue)
    const { container } = render(
      <PatientInquiriesController api={createApi({ readQueue })} loginHref="/login" mode="index" />,
    )
    const announcement = container.querySelector('[aria-label="Patient inquiry list"] [aria-live="polite"]')
    expect(announcement?.textContent).toBe('')

    fireEvent.click(await screen.findByRole('button', { name: /^Closed/ }))
    const emptyHeading = await screen.findByRole('heading', { level: 2 })
    const emptyMessage = emptyHeading.nextElementSibling?.textContent
    expect(emptyMessage).toBeTruthy()
    expect(announcement?.textContent).toBe(emptyMessage)

    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    const retry = await screen.findByRole('button', { name: 'Try again' })
    const errorMessage = retry.previousElementSibling?.textContent
    expect(errorMessage).toBeTruthy()
    expect(announcement?.textContent).toContain(errorMessage)

    retry.focus()
    fireEvent.click(retry, { detail: 0 })
    await waitFor(() => expect(announcement?.textContent).toBe(''))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^All/ }))
  })

  it('uses a real inquiry link and waits for the detail route before marking it read', async () => {
    const api = createApi()

    render(<PatientInquiriesController api={api} loginHref="/login/patient?next=%2Fpatient%2Finquiries" mode="index" />)

    const inquiryLink = await screen.findByRole('link', { name: /Izmir Coast Dental/u })
    expect(api.updateReadPosition).not.toHaveBeenCalled()
    expect(inquiryLink.getAttribute('href')).toBe('/en/patient/inquiries/inquiry-1')
  })

  it('does not write a patient read position without a visible clinic message', async () => {
    const api = createApi({
      readDetail: vi.fn().mockResolvedValue({
        changeCursor: 'detail-patient-only',
        inquiry: {
          ...detail,
          timeline: [{ ...clinicReply, actor: { ...clinicReply.actor, isCurrentActor: true, kind: 'patient' } }],
        },
        unchanged: false,
      }),
    })

    render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
      />,
    )

    await screen.findAllByText('Would Tuesday work?')
    expect(api.updateReadPosition).not.toHaveBeenCalled()
  })

  it('reserves, uploads, finalizes, and binds one attachment before confirming the message', async () => {
    const operations: string[] = []
    const createDraft = vi.fn(async () => {
      operations.push('create')
      return {
        draftId: 'draft-1',
        expiresAt: '2026-08-25T12:00:00.000Z',
        upload: { headers: { 'Content-Type': 'application/pdf' }, method: 'PUT' as const, url: 'https://storage.test' },
      }
    })
    const uploadDraft = vi.fn(async ({ onProgress }) => {
      operations.push('upload')
      onProgress?.(50)
      onProgress?.(100)
    })
    const finalizeDraft = vi.fn(async () => {
      operations.push('finalize')
      return { finalized: true as const }
    })
    const sendMessage = vi.fn(async () => {
      operations.push('send')
      return { inquiry: { ...detail, revision: 3 } }
    })
    const api = createApi({ createDraft, finalizeDraft, sendMessage, uploadDraft })
    const { container } = render(
      <PatientInquiriesController
        api={api}
        initialInquiryId="inquiry-1"
        loginHref="/login/patient?next=%2Fpatient%2Finquiries%2Finquiry-1"
        mode="detail"
      />,
    )

    await screen.findAllByText('Would Tuesday work?')
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    const file = new File(['synthetic report'], 'report.pdf', { type: 'application/pdf' })
    fireEvent.change(fileInput as HTMLInputElement, { target: { files: [file] } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: 'Attached report.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1))
    expect(operations).toEqual(['create', 'upload', 'finalize', 'send'])
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ attachmentDraftId: 'draft-1', inquiryId: 'inquiry-1', text: 'Attached report.' }),
    )
    expect((fileInput as HTMLInputElement).value).toBe('')
  })

  it('loads older inquiries through the queue cursor and appends them', async () => {
    const olderItem = { ...item, id: 'inquiry-2', preview: 'Older synthetic inquiry.' }
    const readQueue = vi
      .fn()
      .mockResolvedValueOnce({ ...queue, nextCursor: 'page-2' })
      .mockResolvedValueOnce({ ...queue, changeCursor: 'queue-2', items: [olderItem], nextCursor: undefined })
    const api = createApi({ readQueue })

    render(<PatientInquiriesController api={api} loginHref="/login" mode="index" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Load more inquiries' }))
    expect(await screen.findByText('Older synthetic inquiry.')).toBeTruthy()
    expect(readQueue).toHaveBeenLastCalledWith({ cursor: 'page-2', lifecycle: 'all', limit: 25 })
    expect(
      screen
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href')?.startsWith('/en/patient/inquiries/inquiry-')),
    ).toHaveLength(2)
  })

  it('keeps a new clinic reply visible when load more is pressed again during a refresh', async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({
      ...item,
      id: String(26 - index),
      preview: `Inquiry ${26 - index}`,
    }))
    const firstPage = {
      ...queue,
      counts: { all: 26, closed: 0, open: 26 },
      items,
      nextCursor: 'after-2',
      unreadCount: 26,
    }
    const reply = {
      ...item,
      id: '1',
      lastActivityAt: '2026-08-25T10:06:00.000Z',
      preview: 'A new reply on the oldest inquiry',
      revision: 3,
    }
    const updated = {
      ...firstPage,
      changeCursor: 'queue-2',
      items: [reply, ...items.slice(0, 24)],
      nextCursor: 'after-3',
    }
    const refresh = deferred<PatientInquiryQueueDTO>()
    const latePage = deferred<PatientInquiryQueueDTO>()
    const readQueue = vi
      .fn<PatientInquiriesApi['readQueue']>()
      .mockResolvedValueOnce(firstPage)
      .mockReturnValueOnce(latePage.promise)
      .mockReturnValueOnce(refresh.promise)
      .mockImplementation(async (input) => {
        if (!input?.cursor) return updated
        return { ...updated, items: input.cursor === 'after-3' ? items.slice(-1) : [], nextCursor: undefined }
      })
    render(<PatientInquiriesController api={createApi({ readQueue })} loginHref="/login" mode="index" />)

    const loadMore = await screen.findByRole('button', { name: 'Load more inquiries' })
    fireEvent.click(loadMore)
    fireEvent(window, new Event('online'))
    fireEvent.click(loadMore)
    await act(async () => refresh.resolve(updated))
    expect(screen.getByText(reply.preview)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Load more inquiries' }))
    expect(await screen.findByText('Inquiry 2')).toBeTruthy()
    await act(async () => {
      latePage.resolve({
        ...firstPage,
        items: [{ ...item, id: 'expired', preview: 'Expired inquiry' }],
        nextCursor: undefined,
      })
    })
    expect(screen.getByText(reply.preview)).toBeTruthy()
    expect(screen.queryByText('Expired inquiry')).toBeNull()
    expect(screen.getAllByRole('link')).toHaveLength(26)
  })

  it.each(['unchanged', 'failed'])(
    'restores access to older inquiries after a refresh even if the old page is still pending (%s)',
    async (refresh) => {
      const firstPage = { ...queue, nextCursor: 'page-2' }
      const latePage = deferred<PatientInquiryQueueDTO>()
      const older = { ...item, id: 'inquiry-2', preview: 'Older inquiry after reconnect' }
      const readQueue = vi.fn().mockResolvedValueOnce(firstPage).mockReturnValueOnce(latePage.promise)
      if (refresh === 'failed') readQueue.mockRejectedValueOnce(new Error('Connection interrupted'))
      else readQueue.mockResolvedValueOnce(firstPage)
      readQueue.mockResolvedValueOnce({ ...queue, items: [older] })
      render(<PatientInquiriesController api={createApi({ readQueue })} loginHref="/login" mode="index" />)

      const loadMore = await screen.findByRole('button', { name: 'Load more inquiries' })
      fireEvent.click(loadMore)
      expect(loadMore.hasAttribute('disabled')).toBe(true)
      await act(async () => {
        fireEvent(window, new Event('online'))
      })
      expect(loadMore.hasAttribute('disabled')).toBe(false)
      fireEvent.click(loadMore)
      expect(await screen.findByText(older.preview)).toBeTruthy()

      await act(async () => {
        latePage.resolve({ ...queue, items: [{ ...item, id: 'inquiry-3', preview: 'Outdated inquiry' }] })
      })
      expect(screen.queryByText('Outdated inquiry')).toBeNull()
      expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).not.toContain(
        '/en/patient/inquiries/inquiry-3',
      )
      expect(screen.getByText(older.preview)).toBeTruthy()
      expect(screen.getByText(item.preview)).toBeTruthy()
    },
  )

  it('still shows a new reply when a retried page already reported the updated list revision', async () => {
    const firstPage = { ...queue, nextCursor: 'page-2' }
    const reply = { ...item, preview: 'New clinic reply while offline', revision: 3 }
    const older = { ...item, id: 'inquiry-2', preview: 'Older inquiry after retry' }
    const readQueue = vi
      .fn<PatientInquiriesApi['readQueue']>()
      .mockResolvedValueOnce(firstPage)
      .mockReturnValueOnce(deferred<PatientInquiryQueueDTO>().promise)
      .mockRejectedValueOnce(new Error('Connection interrupted'))
      .mockResolvedValueOnce({ ...queue, changeCursor: 'queue-2', items: [older] })
      .mockResolvedValueOnce({ ...firstPage, changeCursor: 'queue-2', items: [reply] })
    render(<PatientInquiriesController api={createApi({ readQueue })} loginHref="/login" mode="index" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Load more inquiries' }))
    fireEvent(window, new Event('online'))
    fireEvent.click(await screen.findByRole('button', { name: 'Load more inquiries' }))
    expect(await screen.findByText(older.preview)).toBeTruthy()
    await act(async () => {
      fireEvent(window, new Event('focus'))
    })
    expect(screen.getByText(reply.preview)).toBeTruthy()
  })

  it('uses the refreshed cursor for a load more click during reconnection', async () => {
    const firstPage = { ...queue, nextCursor: 'before-reply' }
    const reply = { ...item, id: 'inquiry-2', preview: 'A new answer after reconnect', revision: 3 }
    const refresh = deferred<PatientInquiryQueueDTO>()
    const readQueue = vi
      .fn<PatientInquiriesApi['readQueue']>()
      .mockResolvedValueOnce(firstPage)
      .mockReturnValueOnce(deferred<PatientInquiryQueueDTO>().promise)
      .mockRejectedValueOnce(new Error('Connection interrupted'))
      .mockReturnValueOnce(refresh.promise)
      .mockImplementation(async (input) => ({
        ...queue,
        changeCursor: 'queue-2',
        items: input?.cursor === 'after-reply' ? [item] : [],
      }))
    render(<PatientInquiriesController api={createApi({ readQueue })} loginHref="/login" mode="index" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Load more inquiries' }))
    fireEvent(window, new Event('online'))
    const retry = await screen.findByRole('button', { name: 'Load more inquiries' })
    fireEvent(window, new Event('focus'))
    fireEvent.click(retry)
    expect(retry.hasAttribute('disabled')).toBe(true)
    await act(async () => {
      refresh.resolve({ ...firstPage, changeCursor: 'queue-2', items: [reply], nextCursor: 'after-reply' })
    })
    expect(screen.getByText(reply.preview)).toBeTruthy()
    expect(screen.getByText(item.preview)).toBeTruthy()
    expect(readQueue).toHaveBeenLastCalledWith({ cursor: 'after-reply', lifecycle: 'all', limit: 25 })
  })

  it('continues past the last loaded page when a refresh finds no changes', async () => {
    const second = { ...item, id: 'inquiry-2', preview: 'On the second page' }
    const third = { ...item, id: 'inquiry-3', preview: 'On the third page' }
    const firstPage = { ...queue, nextCursor: 'page-2' }
    const refresh = deferred<PatientInquiryQueueDTO>()
    const readQueue = vi
      .fn<PatientInquiriesApi['readQueue']>()
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce({ ...queue, items: [second], nextCursor: 'page-3' })
      .mockReturnValueOnce(refresh.promise)
      .mockImplementation(async (input) => ({ ...queue, items: input?.cursor === 'page-3' ? [third] : [] }))
    render(<PatientInquiriesController api={createApi({ readQueue })} loginHref="/login" mode="index" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Load more inquiries' }))
    expect(await screen.findByText(second.preview)).toBeTruthy()
    fireEvent(window, new Event('focus'))
    fireEvent.click(screen.getByRole('button', { name: 'Load more inquiries' }))
    expect(readQueue).toHaveBeenCalledTimes(3)

    await act(async () => refresh.resolve(firstPage))
    expect(screen.getByText(item.preview)).toBeTruthy()
    expect(screen.getByText(second.preview)).toBeTruthy()
    expect(screen.getByText(third.preview)).toBeTruthy()
  })

  it('keeps attachment removal disabled while the upload is in flight', async () => {
    const upload = deferred<void>()
    const api = createApi({
      createDraft: vi.fn().mockResolvedValue({
        draftId: 'draft-1',
        expiresAt: '2026-08-25T12:00:00.000Z',
        upload: { headers: {}, method: 'PUT', url: 'https://storage.test' },
      }),
      uploadDraft: vi.fn(() => upload.promise),
    })
    const { container } = render(
      <PatientInquiriesController api={api} initialInquiryId="inquiry-1" loginHref="/login" mode="detail" />,
    )
    await screen.findAllByText('Would Tuesday work?')
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(['scan'], 'scan.pdf', { type: 'application/pdf' })] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    const remove = await screen.findByRole('button', { name: 'Remove attachment' })
    await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(true))
    expect(screen.getByRole('progressbar', { name: 'Attachment upload progress' })).toBeTruthy()
    upload.resolve()
  })
})
