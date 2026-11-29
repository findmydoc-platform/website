import { createContext, useContext } from 'react'
import type { ClinicProfileCopy } from '@/features/clinicDetail/profileCopy'

export const ClinicProfileCopyContext = createContext<ClinicProfileCopy | null>(null)

export function useClinicProfileCopy() {
  const copy = useContext(ClinicProfileCopyContext)
  if (!copy) throw new Error('Clinic profile copy is required.')
  return copy
}
