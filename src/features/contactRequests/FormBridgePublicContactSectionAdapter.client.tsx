'use client'

import {
  PublicContactSection,
  type ContactRequestSubmitter,
  type PublicContactSectionProps,
} from '@/components/organisms/Contact'

import { submitFormBridgeContactRequest } from './formBridgeBrowserGateway.client'

const onSubmitContact: ContactRequestSubmitter = (targetSlug, payload, genericErrorMessage) =>
  submitFormBridgeContactRequest(targetSlug, payload, genericErrorMessage)

export function FormBridgePublicContactSectionAdapter({
  copyPreview,
  ...props
}: Omit<PublicContactSectionProps, 'onSubmitContact'> & { copyPreview?: boolean }) {
  return <PublicContactSection {...props} onSubmitContact={copyPreview ? async () => {} : onSubmitContact} />
}
