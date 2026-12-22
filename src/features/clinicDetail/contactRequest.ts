import { iso, uuid } from 'zod/mini'

import { isObject } from '@/utilities/deepMerge'
import { ClinicContactRequestError, type ClinicContactRequestSubmitter } from './contracts'

const preparationReference = uuid()
const preparationExpiration = iso.datetime({ offset: true })

export const submitClinicContactRequest: ClinicContactRequestSubmitter = async (payload, authenticated) => {
  if (!authenticated && !navigator.locks) throw new ClinicContactRequestError('unsupportedBrowser')
  const send = () =>
    fetch(authenticated ? '/api/patient/inquiries' : '/api/patient/inquiry-preparations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  const response = await (authenticated ? send() : navigator.locks.request('findmydoc-inquiry-preparations', send))
  const result: unknown = await response.json().catch(() => null)
  const body: Record<string, unknown> = isObject(result) ? result : {}

  if (!response.ok) {
    const error = isObject(body.error) ? body.error : null
    if (
      authenticated &&
      (response.status === 401 || error?.code === 'INQUIRY_UNAUTHORIZED' || error?.code === 'INQUIRY_ACCESS_DENIED')
    )
      throw new ClinicContactRequestError('sessionExpired')
    const field = error?.field ?? body.field
    if (field === 'pair') throw new ClinicContactRequestError('pairUnavailable')
    if (field === 'doctor') throw new ClinicContactRequestError('doctorUnavailable')
    if (field === 'treatment') throw new ClinicContactRequestError('treatmentUnavailable')
    throw new ClinicContactRequestError('failed')
  }

  if (!authenticated) {
    const reference = preparationReference.safeParse(body.reference)
    const expiresAt = preparationExpiration.safeParse(body.expiresAt)
    if (body.status !== 'saved-not-sent' || !reference.success || !expiresAt.success)
      throw new ClinicContactRequestError('unconfirmedSave')
    return { id: reference.data, preparation: { reference: reference.data, expiresAt: expiresAt.data } }
  }
  if ('status' in body && body.status !== 'submitted') throw new ClinicContactRequestError('unconfirmedSend')
  const inquiry = 'inquiry' in body ? body.inquiry : body
  const id = isObject(inquiry) ? inquiry.id : null
  if (typeof id === 'string' && id.trim()) return { id }
  if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) return { id: String(id) }
  throw new ClinicContactRequestError('unconfirmedSend')
}
