import {
  AUTH_CONFIRMATION_PATH,
  PATIENT_LOGIN_PATH,
  RECOVERY_COMPLETION_PATH,
  localizedPatientAuthPath,
} from '@/i18n/patientAuthPath'
import { patientInquiriesLocaleFromPath } from '@/i18n/patientInquiriesPath'

const patientAuthCopyPaths = [
  PATIENT_LOGIN_PATH,
  '/register/patient',
  AUTH_CONFIRMATION_PATH,
  '/auth/password/reset',
  RECOVERY_COMPLETION_PATH,
] as const

const localizedPatientAuthCopyPaths = new Set<string>(
  patientAuthCopyPaths.flatMap((path) =>
    (['de', 'en'] as const).map((locale) => localizedPatientAuthPath(path, locale)),
  ),
)

export function usesPatientAccountRuntimeCopy(pathname: string) {
  const path = pathname.replace(/\/$/, '')
  return localizedPatientAuthCopyPaths.has(path) || patientInquiriesLocaleFromPath(path) !== null
}
