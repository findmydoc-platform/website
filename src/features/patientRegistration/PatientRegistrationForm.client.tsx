'use client'

import { startTransition, type Ref } from 'react'
import { useRouter } from 'next/navigation'
import type { RegistrationSubmitHandler } from '@/components/organisms/Auth/RegistrationForm'
import { submitPatientRegistration } from '@/auth/utilities/registrationSubmissions'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { PatientRegistrationCopy } from '@/features/uiCopy/patientRegistration'

import { PatientRegistrationFormContent } from './components/PatientRegistrationFormContent'

type PatientRegistrationFormProps = Readonly<{
  copy: PatientRegistrationCopy
  locale?: UiCopyLocale
  formRef?: Ref<HTMLFormElement>
  initialValues?: Record<string, string>
  containerClassName?: string
  onSubmit?: RegistrationSubmitHandler
  loginHref: string
  successHref: string
}>

export function PatientRegistrationForm({
  copy,
  locale = 'en',
  formRef,
  containerClassName,
  initialValues,
  onSubmit,
  loginHref,
  successHref,
}: PatientRegistrationFormProps) {
  const router = useRouter()

  const submit = async (formData: Record<string, string>) => {
    const failure = await submitPatientRegistration(formData, locale).catch(() => 'registrationFailed' as const)
    if (failure) throw new Error(copy.errors[failure])
  }

  return (
    <PatientRegistrationFormContent
      copy={copy}
      formRef={formRef}
      initialValues={initialValues}
      loginHref={loginHref}
      homeHref="/"
      containerClassName={containerClassName}
      onSubmit={onSubmit ?? submit}
      onSuccess={() => {
        startTransition(() => {
          router.push(successHref)
        })
      }}
    />
  )
}
