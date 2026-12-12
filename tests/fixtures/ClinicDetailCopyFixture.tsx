import type { ComponentProps } from 'react'

import { ClinicDetailClientAdapter as Adapter } from '@/app/(frontend)/clinics/[slug]/ClinicDetailClientAdapter.client'
import { getClinicProfileCopyInput } from '@/stories/fixtures/clinicProfileCopy'

type Props = Omit<ComponentProps<typeof Adapter>, 'copyInput' | 'favoriteFeedback'> &
  Partial<Pick<ComponentProps<typeof Adapter>, 'copyInput'>>

export function ClinicDetailClientAdapter({
  locale = 'en',
  copyInput = getClinicProfileCopyInput(locale),
  ...props
}: Props) {
  return (
    <Adapter
      {...props}
      locale={locale}
      copyInput={copyInput}
      favoriteFeedback={{
        requiresLogin: 'Synthetic sign-in status',
        error: 'Synthetic save error',
        saved: 'Synthetic save confirmation',
        removed: 'Synthetic removal confirmation',
      }}
    />
  )
}
