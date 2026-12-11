'use client'

import { submitClinicRegistration } from '@/auth/utilities/clinicRegistrationSubmission'
import {
  ClinicRegistrationFunnel,
  type ClinicRegistrationFunnelProps,
} from '@/components/templates/ClinicRegistrationFunnel'

export function ClinicApplicationForm({
  copyPreview,
  ...props
}: Omit<ClinicRegistrationFunnelProps, 'onSubmit'> & { copyPreview?: boolean }) {
  return <ClinicRegistrationFunnel {...props} onSubmit={copyPreview ? async () => {} : submitClinicRegistration} />
}
