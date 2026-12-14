import type { ComponentProps } from 'react'

import { RegistrationForm } from '@/components/organisms/Auth/RegistrationForm'
import type { PatientRegistrationCopy } from '@/features/uiCopy/patientRegistration'
import { cn } from '@/utilities/ui'

type Props = Pick<ComponentProps<typeof RegistrationForm>, 'formRef' | 'initialValues' | 'onSubmit' | 'onSuccess'> & {
  copy: PatientRegistrationCopy
  loginHref: string
  homeHref: string
  containerClassName?: string
}

export function PatientRegistrationFormContent({ copy, loginHref, homeHref, containerClassName, ...formProps }: Props) {
  return (
    <RegistrationForm
      title={copy.title}
      description={copy.description}
      fields={copy.fields}
      submitButtonText={copy.submitButtonText}
      successMessage={copy.successMessage}
      formMessages={copy.formMessages}
      links={{
        login: { href: loginHref, text: copy.signInLink },
        home: { href: homeHref, text: copy.homeLink },
      }}
      containerClassName={cn(
        containerClassName,
        '[&_a]:underline [&_a]:underline-offset-4 max-sm:[&_a]:inline-flex max-sm:[&_a]:min-h-11 max-sm:[&_a]:items-center max-sm:[&_a]:align-middle',
      )}
      {...formProps}
    />
  )
}
