import { createContext, useContext } from 'react'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export const ClinicProfileLocale = createContext<UiCopyLocale>('en')

export function useClinicProfileLocale() {
  return useContext(ClinicProfileLocale)
}
