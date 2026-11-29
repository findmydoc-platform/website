import * as React from 'react'
import type { ClinicDetailDoctor } from '@/features/clinicDetail/contracts'
import {
  computeNextVisibleFurtherTreatmentCount,
  resolveDoctorSelectionToggle,
  sanitizeSelectedId,
} from '@/features/clinicDetail/clinicDetailInteraction.logic'
import { useClinicInquiry, type UseClinicInquiryArgs } from '@/features/clinicDetail/useClinicInquiry'

type UseClinicDetailInteractionStateArgs = Omit<UseClinicInquiryArgs, 'treatments'> & {
  heroDoctors: ClinicDetailDoctor[]
  sortedTreatments: UseClinicInquiryArgs['treatments']
  furtherTreatmentPageSize: number
}

export function useClinicDetailInteractionState({
  heroDoctors,
  sortedTreatments,
  furtherTreatmentPageSize,
  ...input
}: UseClinicDetailInteractionStateArgs) {
  const {
    handleDoctorSelectionChange: chooseDoctor,
    handleTreatmentSelectionChange,
    resetContactFeedback,
    ...inquiry
  } = useClinicInquiry({ ...input, treatments: sortedTreatments })
  const { doctors, clinicSlug, initialContactFormFields, inquiryCreation } = input
  const [activeHeroDoctorId, setActiveHeroDoctorId] = React.useState('')
  const [activeCuratedIndex, setActiveCuratedIndex] = React.useState(0)
  const [visibleFurtherTreatmentCount, setVisibleFurtherTreatmentCount] = React.useState(furtherTreatmentPageSize)
  const ourDoctorsRef = React.useRef<HTMLElement>(null)
  const contactFormRef = React.useRef<HTMLElement>(null)
  const contactFormFeedbackRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    setActiveHeroDoctorId('')
    setActiveCuratedIndex(0)
    setVisibleFurtherTreatmentCount(furtherTreatmentPageSize)
  }, [clinicSlug, furtherTreatmentPageSize, initialContactFormFields, inquiryCreation])

  React.useEffect(() => {
    const validHeroDoctorId = sanitizeSelectedId(
      activeHeroDoctorId,
      heroDoctors.map((doctor) => doctor.id),
    )
    if (validHeroDoctorId !== activeHeroDoctorId) setActiveHeroDoctorId(validHeroDoctorId)
  }, [activeHeroDoctorId, heroDoctors])

  const selectedDoctorIndex = doctors.findIndex((doctor) => doctor.id === inquiry.selectedDoctorId)
  const relatedActiveIndex = selectedDoctorIndex >= 0 ? selectedDoctorIndex : undefined

  const scrollToContactForm = React.useCallback(() => {
    const contactForm = contactFormRef.current
    if (!contactForm) return

    contactForm.scrollIntoView({ behavior: 'smooth', block: 'start' })
    window.setTimeout(() => {
      contactForm.focus({ preventScroll: true })
    }, 250)
  }, [])

  const scrollToOurDoctors = React.useCallback(() => {
    ourDoctorsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const chooseTreatmentAndScroll = React.useCallback(
    (treatmentId: string) => {
      handleTreatmentSelectionChange(treatmentId)
      scrollToContactForm()
    },
    [handleTreatmentSelectionChange, scrollToContactForm],
  )

  const showMoreFurtherTreatments = React.useCallback(() => {
    setVisibleFurtherTreatmentCount((count) => computeNextVisibleFurtherTreatmentCount(count, furtherTreatmentPageSize))
  }, [furtherTreatmentPageSize])

  const toggleDoctorSelection = React.useCallback(
    (doctorId: string) => {
      const result = resolveDoctorSelectionToggle(activeHeroDoctorId, doctorId)
      setActiveHeroDoctorId(result.nextActiveHeroDoctorId)
      chooseDoctor(result.nextSelectedDoctorId)
      if (result.shouldScrollToOurDoctors) scrollToOurDoctors()
    },
    [activeHeroDoctorId, chooseDoctor, scrollToOurDoctors],
  )

  const handleDoctorSelectionChange = React.useCallback(
    (doctorId: string) => {
      chooseDoctor(doctorId)
      setActiveHeroDoctorId(heroDoctors.some((doctor) => doctor.id === doctorId) ? doctorId : '')
    },
    [chooseDoctor, heroDoctors],
  )

  const handleContactDoctor = React.useCallback(
    (doctorId?: string) => {
      if (doctorId) handleDoctorSelectionChange(doctorId)
      else resetContactFeedback()
      scrollToContactForm()
    },
    [handleDoctorSelectionChange, resetContactFeedback, scrollToContactForm],
  )

  const handleRelatedDoctorIndexChange = React.useCallback(
    (nextIndex: number) => {
      const doctor = doctors[nextIndex]
      if (doctor) handleDoctorSelectionChange(doctor.id)
    },
    [doctors, handleDoctorSelectionChange],
  )

  return {
    ...inquiry,
    ourDoctorsRef,
    contactFormRef,
    contactFormFeedbackRef,
    activeHeroDoctorId,
    activeCuratedIndex,
    visibleFurtherTreatmentCount,
    relatedActiveIndex,
    setActiveCuratedIndex,
    scrollToContactForm,
    chooseTreatmentAndScroll,
    showMoreFurtherTreatments,
    toggleDoctorSelection,
    handleContactDoctor,
    handleRelatedDoctorIndexChange,
    handleDoctorSelectionChange,
    handleTreatmentSelectionChange,
  }
}
