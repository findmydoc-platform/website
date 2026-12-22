import { pairChangeInput } from '@/features/clinicPairs/contracts'
import { changeClinicPair } from '@/features/clinicPairs/changes'
import { LastClinicPair } from '@/features/clinicPairs/impact'
import { AssignmentRequired } from '@/features/clinicPairs/activation'
import type { PayloadHandler, PayloadRequest } from 'payload'
import type { ZodType } from 'zod'

import { resolveClinicScopeBootstrap } from '@/features/clinicDashboard/bootstrap'
import type { ClinicDashboardCapability } from '@/features/clinicDashboard/bootstrap'
import {
  clinicTreatmentCreateInputSchema,
  clinicTreatmentUpdateInputSchema,
  type ClinicTreatmentOfferingDTO,
} from '@/features/clinicDashboard/treatments/contracts'
import {
  ClinicTreatmentServiceError,
  createClinicTreatment,
  readClinicTreatmentSnapshot,
  updateClinicTreatment,
} from '@/features/clinicDashboard/treatments/service'
import { toLoggedError } from '@/utilities/logging/shared'
import { addDoctorTreatments, doctorTreatmentInput, readDoctorTreatments } from '@/features/doctorProfiles/treatments'
import {
  CLINIC_DASHBOARD_ERROR_CODES,
  clinicDashboardPrivateJsonResponse as bootstrapPrivateJson,
} from './clinicDashboardBootstrap'
import { CLINIC_SCOPE_CONTRACT_HEADER, hasClinicScopeContract } from '@/features/clinicDashboard/contractNegotiation'

const pairContractHeader = 'X-Findmydoc-Clinic-Pairs-Contract'
const treatmentsContractHeader = 'X-Findmydoc-Clinic-Treatments-Contract'
const treatmentsContract = 'clinic-treatments-v2'

function projectOffering(offering: ClinicTreatmentOfferingDTO, includeDetails: boolean) {
  if (includeDetails || !offering.offerDetails) return offering
  const legacy = { ...offering }
  delete legacy.offerDetails
  return legacy
}

const clinicDashboardPrivateJsonResponse = (body: unknown, status = 200): Response => {
  const response = bootstrapPrivateJson(body, status)
  response.headers.set('Vary', `Authorization, ${CLINIC_SCOPE_CONTRACT_HEADER}, ${treatmentsContractHeader}`)
  return response
}

const CLINIC_TREATMENT_ERROR_CODES = {
  conflict: 'CLINIC_TREATMENT_CONFLICT',
  invalidInput: 'CLINIC_TREATMENT_INVALID_INPUT',
  notFound: 'CLINIC_TREATMENT_NOT_FOUND',
} as const

type AuthorizedClinic =
  | { ok: true; clinicId: string; includeDetails: boolean }
  | {
      ok: false
      response: Response
    }

const authorizeClinic = async (
  req: PayloadRequest,
  requiredCapability: ClinicDashboardCapability,
): Promise<AuthorizedClinic> => {
  const clinicId = req.routeParams?.clinicId
  const version = req.headers.get(treatmentsContractHeader)
  if (
    (version !== null && version !== treatmentsContract) ||
    !hasClinicScopeContract(req.headers) ||
    typeof clinicId !== 'string' ||
    !/^[1-9]\d*$/u.test(clinicId) ||
    !Number.isSafeInteger(Number(clinicId))
  ) {
    return {
      ok: false,
      response: clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.invalidInput } }, 400),
    }
  }
  const result = await resolveClinicScopeBootstrap(req)

  switch (result.status) {
    case 'success': {
      const target = result.data.clinics.find((clinic) => clinic.id === clinicId)
      return target?.capabilities.includes(requiredCapability)
        ? { ok: true, clinicId: target.id, includeDetails: version === treatmentsContract }
        : {
            ok: false,
            response: clinicDashboardPrivateJsonResponse(
              { error: { code: CLINIC_DASHBOARD_ERROR_CODES.accessDenied } },
              403,
            ),
          }
    }
    case 'access-denied':
      return {
        ok: false,
        response: clinicDashboardPrivateJsonResponse(
          { error: { code: CLINIC_DASHBOARD_ERROR_CODES.accessDenied } },
          403,
        ),
      }
    case 'unavailable':
      return {
        ok: false,
        response: clinicDashboardPrivateJsonResponse(
          { error: { code: CLINIC_DASHBOARD_ERROR_CODES.temporarilyUnavailable } },
          503,
        ),
      }
    case 'unauthorized':
      return {
        ok: false,
        response: clinicDashboardPrivateJsonResponse(
          { error: { code: CLINIC_DASHBOARD_ERROR_CODES.unauthorized } },
          401,
        ),
      }
  }
}

const readBody = async <T>(req: PayloadRequest, schema: ZodType<T>): Promise<T | Response> => {
  const body = typeof req.json === 'function' ? await req.json().catch(() => undefined) : undefined
  const parsed = schema.safeParse(body)
  return parsed.success
    ? parsed.data
    : clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.invalidInput } }, 400)
}

const serviceErrorResponse = (error: ClinicTreatmentServiceError): Response => {
  switch (error.kind) {
    case 'conflict':
      return clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.conflict } }, 409)
    case 'invalid-input':
      return clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.invalidInput } }, 422)
    case 'not-found':
      return clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.notFound } }, 404)
    case 'unavailable':
      return clinicDashboardPrivateJsonResponse(
        { error: { code: CLINIC_DASHBOARD_ERROR_CODES.temporarilyUnavailable } },
        503,
      )
  }
}

const unexpectedErrorResponse = (req: PayloadRequest, error: unknown, operation: string): Response => {
  if (error && typeof error === 'object' && 'status' in error && error.status === 403)
    return clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_DASHBOARD_ERROR_CODES.accessDenied } }, 403)
  req.payload.logger.error(
    {
      err: toLoggedError(error),
      event: `clinic_dashboard.treatments.${operation}_failed`,
    },
    'Clinic Dashboard treatment operation failed',
  )
  return clinicDashboardPrivateJsonResponse(
    { error: { code: CLINIC_DASHBOARD_ERROR_CODES.temporarilyUnavailable } },
    503,
  )
}

export const clinicDashboardTreatmentsGetHandler: PayloadHandler = async (req) => {
  const authorization = await authorizeClinic(req, 'clinic-treatments:view')
  if (!authorization.ok) return authorization.response

  try {
    const snapshot = await readClinicTreatmentSnapshot(req, authorization.clinicId)
    return clinicDashboardPrivateJsonResponse({
      catalogue: snapshot.catalogue,
      offerings: snapshot.offerings.map((offer) => projectOffering(offer, authorization.includeDetails)),
    })
  } catch (error: unknown) {
    if (error instanceof ClinicTreatmentServiceError) return serviceErrorResponse(error)
    return unexpectedErrorResponse(req, error, 'read')
  }
}

export const clinicDashboardTreatmentsPostHandler: PayloadHandler = async (req) => {
  const authorization = await authorizeClinic(req, 'clinic-treatments:edit')
  if (!authorization.ok) return authorization.response
  const input = await readBody(
    req,
    authorization.includeDetails
      ? clinicTreatmentCreateInputSchema
      : clinicTreatmentCreateInputSchema.omit({ offerDetails: true }),
  )
  if (input instanceof Response) return input

  try {
    const created = await createClinicTreatment(req, authorization.clinicId, input)
    return clinicDashboardPrivateJsonResponse(projectOffering(created, authorization.includeDetails), 201)
  } catch (error: unknown) {
    if (error instanceof ClinicTreatmentServiceError) return serviceErrorResponse(error)
    return unexpectedErrorResponse(req, error, 'create')
  }
}

export const clinicDashboardTreatmentsPatchHandler: PayloadHandler = async (req) => {
  const authorization = await authorizeClinic(req, 'clinic-treatments:edit')
  if (!authorization.ok) return authorization.response
  const input = await readBody(
    req,
    authorization.includeDetails
      ? clinicTreatmentUpdateInputSchema
      : clinicTreatmentUpdateInputSchema.omit({ offerDetails: true }),
  )
  if (input instanceof Response) return input

  try {
    const updated = await updateClinicTreatment(req, authorization.clinicId, input)
    return clinicDashboardPrivateJsonResponse(projectOffering(updated, authorization.includeDetails))
  } catch (error: unknown) {
    if (error instanceof AssignmentRequired)
      return clinicDashboardPrivateJsonResponse({ error: { code: 'ASSIGNMENT_REQUIRED' } }, 422)
    if (error instanceof ClinicTreatmentServiceError) return serviceErrorResponse(error)
    return unexpectedErrorResponse(req, error, 'update')
  }
}

const doctorTreatmentHandler =
  (method: 'get' | 'post'): PayloadHandler =>
  async (req) => {
    const authorization = await authorizeClinic(
      req,
      method === 'get' ? 'clinic-treatments:view' : 'clinic-treatments:edit',
    )
    if (!authorization.ok) return authorization.response
    if (req.searchParams.size > 0)
      return clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.invalidInput } }, 400)
    const clinicId = Number(authorization.clinicId)
    try {
      if (method === 'get') return clinicDashboardPrivateJsonResponse(await readDoctorTreatments(req, clinicId))
      const input = await readBody(req, doctorTreatmentInput)
      if (input instanceof Response) return input
      return clinicDashboardPrivateJsonResponse(await addDoctorTreatments(req, clinicId, input))
    } catch (error) {
      if (error && typeof error === 'object' && 'status' in error && error.status === 404)
        return clinicDashboardPrivateJsonResponse({ error: { code: CLINIC_TREATMENT_ERROR_CODES.notFound } }, 404)
      return unexpectedErrorResponse(req, error, 'doctor_assignments')
    }
  }

export const clinicDashboardDoctorTreatmentsGetHandler = doctorTreatmentHandler('get')
export const clinicDashboardDoctorTreatmentsPostHandler = doctorTreatmentHandler('post')

export const clinicDashboardPairChangeHandler: PayloadHandler = async (req) => {
  const json = (body: unknown, status = 200) => {
    const response = clinicDashboardPrivateJsonResponse(body, status)
    response.headers.append('Vary', pairContractHeader)
    return response
  }
  if (req.headers.get(pairContractHeader) !== 'clinic-pairs-v1' || req.searchParams.size)
    return json({ error: { code: CLINIC_TREATMENT_ERROR_CODES.invalidInput } }, 400)
  const authorization = await authorizeClinic(req, 'clinic-treatments:edit')
  if (!authorization.ok) return authorization.response
  const input = await readBody(req, pairChangeInput)
  if (input instanceof Response) return input
  try {
    const result = await changeClinicPair({ req, clinicId: Number(authorization.clinicId), ...input })
    if (result.status === 'preview') {
      const { revision, affected } = result
      return json(
        {
          error: {
            code: input.confirmation ? 'PAIR_CONFIRMATION_STALE' : 'PAIR_CONFIRMATION_REQUIRED',
            preview: { revision, affected },
          },
        },
        409,
      )
    }
    return json({ clinicId: authorization.clinicId, status: 'applied' })
  } catch (error) {
    if (error instanceof LastClinicPair) return json({ error: { code: 'LAST_PAIR_REQUIRED' } }, 409)
    if (error && typeof error === 'object' && 'status' in error) {
      if (error.status === 409) return json({ error: { code: 'PAIR_CONFLICT' } }, 409)
      if (error.status === 404) return json({ error: { code: CLINIC_TREATMENT_ERROR_CODES.notFound } }, 404)
    }
    return unexpectedErrorResponse(req, error, 'pair_change')
  }
}
