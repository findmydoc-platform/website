import * as React from 'react'
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ContactFormFields } from '@/features/clinicDetail/inquiryForm'
import { getInquiryFormFeedback } from '@/stories/fixtures/clinicProfileCopy'
import { useClinicInquiry } from '@/features/clinicDetail/useClinicInquiry'
import {
  ClinicContactRequestError,
  type ClinicContactRequestSubmitter,
  type ClinicDetailDoctor,
  type ClinicDetailTreatment,
} from '@/features/clinicDetail/contracts'

const initialContactFormFields: ContactFormFields = {
  firstName: 'Jane',
  lastName: 'Patient',
  phoneNumber: '+49 30 123456',
  email: 'jane.patient@example.com',
  treatmentTimeline: 'within_two_weeks',
  preferredContactWindow: 'morning',
  note: 'I would like to discuss treatment options.',
  consentAccepted: true,
}

const doctors: ClinicDetailDoctor[] = [
  {
    id: '601',
    name: 'Dr. Ada Care',
    specialty: 'Dermatology',
    image: { src: '/doctor.jpg', alt: 'Dr. Ada Care' },
    contactHref: '#contact-clinic',
  },
]

const treatments: ClinicDetailTreatment[] = [
  {
    id: '301',
    name: 'Routine Checkup',
    doctorIds: ['601'],
  },
  { id: '302', name: 'Other treatment', doctorIds: ['602'] },
]

const submitClinicContactRequest = vi.fn<ClinicContactRequestSubmitter>()

function renderInquiry(inquiryCreation: Parameters<typeof useClinicInquiry>[0]['inquiryCreation'] = { kind: 'guest' }) {
  return renderHook(() =>
    useClinicInquiry({
      clinicId: 1,
      feedback: getInquiryFormFeedback('en'),
      clinicSlug: 'berlin-health',
      doctors,
      treatments,
      initialContactFormFields,
      inquiryCreation,
      onSubmitContactRequest: submitClinicContactRequest,
    }),
  )
}

function submitEvent() {
  return { preventDefault: vi.fn() } as unknown as React.FormEvent<HTMLFormElement>
}

describe('useClinicInquiry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    submitClinicContactRequest.mockResolvedValue({ id: '42' })
  })

  it('clears only an incompatible doctor preference when switching treatment', async () => {
    const { result } = renderInquiry()
    act(() => result.current.handleDoctorSelectionChange('601'))
    act(() => result.current.handleTreatmentSelectionChange('301'))
    expect(result.current.selectedDoctorId).toBe('601')
    act(() => result.current.handleTreatmentSelectionChange('302'))
    expect(result.current.selectedDoctorId).toBe('')
    expect(result.current.clearedDoctor).toBe('Dr. Ada Care')
    await act(() => result.current.handleContactSubmit(submitEvent()))
    expect(submitClinicContactRequest.mock.calls[0]?.[0]).toMatchObject({
      doctorId: undefined,
      treatmentId: '302',
      message: initialContactFormFields.note,
      consent: true,
    })
  })

  it('blocks an incompatible pair before submitting and accepts a corrected single choice', async () => {
    const { result } = renderInquiry()
    act(() => result.current.handleTreatmentSelectionChange('302'))
    act(() => result.current.handleDoctorSelectionChange('601'))
    expect(result.current.contactFormSelectionError).toBe('pair')
    await act(() => result.current.handleContactSubmit(submitEvent()))
    expect(submitClinicContactRequest).not.toHaveBeenCalled()
    expect(result.current.contactFormSelectionError).toBe('pair')
    act(() => result.current.handleTreatmentSelectionChange(''))
    await act(() => result.current.handleContactSubmit(submitEvent()))
    expect(submitClinicContactRequest.mock.calls[0]?.[0]).toMatchObject({ doctorId: '601', treatmentId: undefined })
  })

  it('keeps a successful contact request in sent state and ignores a repeated submit', async () => {
    const { result } = renderInquiry()

    act(() => {
      result.current.handleDoctorSelectionChange('601')
      result.current.handleTreatmentSelectionChange('301')
    })

    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    act(() => {
      result.current.handleDoctorSelectionChange('601')
      result.current.handleTreatmentSelectionChange('301')
    })

    expect(result.current.hasSubmittedContact).toBe(true)
    expect(submitClinicContactRequest).toHaveBeenCalledTimes(1)
    const firstPayload = submitClinicContactRequest.mock.calls[0]?.[0]
    expect(firstPayload?.idempotencyKey).toMatch(/\S{8,}/u)

    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    expect(submitClinicContactRequest).toHaveBeenCalledTimes(1)
  })

  it('ignores two immediate submit events before React rerenders the submitting state', async () => {
    const { result } = renderInquiry()

    act(() => {
      result.current.handleDoctorSelectionChange('601')
    })

    await act(async () => {
      const firstSubmit = result.current.handleContactSubmit(submitEvent())
      const secondSubmit = result.current.handleContactSubmit(submitEvent())
      await Promise.all([firstSubmit, secondSubmit])
    })

    expect(submitClinicContactRequest).toHaveBeenCalledTimes(1)
    expect(result.current.hasSubmittedContact).toBe(true)
  })

  it('allows a new submit after the requester changes a field', async () => {
    const { result } = renderInquiry()

    act(() => {
      result.current.handleDoctorSelectionChange('601')
    })

    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    act(() => {
      result.current.handleContactFieldChange('note', 'I have an updated request.')
    })

    expect(result.current.hasSubmittedContact).toBe(false)

    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    expect(submitClinicContactRequest).toHaveBeenCalledTimes(2)
    const firstPayload = submitClinicContactRequest.mock.calls[0]?.[0]
    const secondPayload = submitClinicContactRequest.mock.calls[1]?.[0]
    expect(secondPayload?.idempotencyKey).not.toBe(firstPayload?.idempotencyKey)
  })

  it('reuses the same request key when retrying after reselecting the same options', async () => {
    submitClinicContactRequest
      .mockRejectedValueOnce(new Error('Temporary failure.'))
      .mockResolvedValueOnce({ id: '42' })
    const { result } = renderInquiry()

    act(() => {
      result.current.handleDoctorSelectionChange('601')
      result.current.handleTreatmentSelectionChange('301')
    })
    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })
    act(() => {
      result.current.handleDoctorSelectionChange('601')
      result.current.handleTreatmentSelectionChange('301')
    })
    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    expect(submitClinicContactRequest).toHaveBeenCalledTimes(2)
    const firstPayload = submitClinicContactRequest.mock.calls[0]?.[0]
    const secondPayload = submitClinicContactRequest.mock.calls[1]?.[0]
    expect(firstPayload?.idempotencyKey).toMatch(/\S{8,}/u)
    expect(secondPayload?.idempotencyKey).toBe(firstPayload?.idempotencyKey)
  })

  it('uses the authenticated patient endpoint without sending browser identity fields', async () => {
    const { result } = renderInquiry({
      kind: 'authenticated',
      loginHref: '/login/patient?next=%2Fclinics%2Fberlin-health',
      account: {
        id: '17',
        email: 'account.patient@example.com',
        firstName: 'Account',
        lastName: 'Patient',
        phoneNumber: '+49 30 999999',
      },
    })

    act(() => {
      result.current.handleDoctorSelectionChange('601')
    })
    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    expect(submitClinicContactRequest).toHaveBeenCalledWith(expect.any(Object), true)
    const requestPayload = submitClinicContactRequest.mock.calls[0]?.[0]
    expect(requestPayload).not.toHaveProperty('actorId')
    expect(requestPayload).not.toHaveProperty('patientId')
    expect(requestPayload?.expectedPatientId).toBe('17')
    expect(requestPayload).not.toHaveProperty('email')
    expect(requestPayload).not.toHaveProperty('fullName')
    expect(requestPayload).not.toHaveProperty('phoneNumber')
    expect(requestPayload?.clinicId).toBe('1')
    expect(result.current.submittedInquiryHref).toBe('/en/patient/inquiries/42')
    expect(result.current.isPhoneLocked).toBe(true)
  })

  it('retains the entered inquiry and retries the same authenticated submission after a 401', async () => {
    submitClinicContactRequest.mockRejectedValueOnce(new ClinicContactRequestError('sessionExpired'))
    const { result } = renderInquiry({
      kind: 'authenticated',
      loginHref: '/login/patient?next=%2Fclinics%2Fberlin-health',
      account: {
        id: '17',
        email: 'account.patient@example.com',
        firstName: 'Account',
        lastName: 'Patient',
        phoneNumber: '+49 30 999999',
      },
    })
    act(() => {
      result.current.handleDoctorSelectionChange('601')
      result.current.handleContactFieldChange('note', 'Please call me about this treatment.')
    })

    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    expect(result.current.requiresReauthentication).toBe(true)
    expect(result.current.hasSubmittedContact).toBe(false)
    expect(result.current.contactFormMessageTone).toBe('error')
    expect(result.current.contactFormFields.note).toBe('Please call me about this treatment.')
    expect(result.current.selectedDoctorId).toBe('601')

    await act(async () => {
      await result.current.handleContactSubmit(submitEvent())
    })

    expect(submitClinicContactRequest).toHaveBeenCalledTimes(2)
    expect(submitClinicContactRequest.mock.calls[1]).toEqual(submitClinicContactRequest.mock.calls[0])
    expect(result.current.requiresReauthentication).toBe(false)
    expect(result.current.hasSubmittedContact).toBe(true)
  })
})
