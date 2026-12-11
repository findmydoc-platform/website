import { copyLocales } from '@/features/uiCopy/author/contract'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'

export const resetSubmitKey = 'auth.passwordRecovery.request.submit'
const prefix = 'auth.passwordRecovery.request.'

const route = (locale: UiCopyLocale) => localizedPatientAuthPath('/auth/password/reset', locale)
const paths = (suffix = '') => ({ de: route('de') + suffix, en: route('en') + suffix })
const states = {
  request: { id: 'password-reset-request', label: 'Request form', paths: paths() },
  expired: { id: 'password-reset-expired', label: 'Expired link', paths: paths('/expired') },
} as const
const form = { id: 'password-reset-form', label: 'Password reset form' }
const page = { id: 'password-reset', label: 'Password reset', routes: paths() }

const defaultFields = ['title', 'description', 'email', 'submit', 'requiredEmail', 'invalidEmail']
const conditionalFields = ['sending', 'invalidRequest', 'unavailable', 'success', 'pageTitle', 'savedInquiry']

export const passwordRecoveryUsage = [
  ...defaultFields.map((key) => ({
    key: prefix + key,
    page,
    component: form,
    states: [states.request, states.expired],
    editable: key === 'submit',
  })),
  { key: prefix + 'expired', page, component: form, states: [states.expired], editable: false },
  ...conditionalFields.map((key) => ({
    key: prefix + key,
    page,
    component: form,
    states: [],
    editable: key === 'sending' || key === 'invalidRequest',
  })),
]

export function passwordRecoveryPreviewTarget(path: string) {
  for (const locale of copyLocales) {
    if (path === states.request.paths[locale]) return { kind: states.request.id, locale }
    if (path === states.expired.paths[locale]) return { kind: states.expired.id, locale }
  }
  return null
}
