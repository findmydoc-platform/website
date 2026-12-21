import { readClinicPairs } from '@/features/clinicPairs/eligibility'
import { createHash } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { clinicAssignmentRelationId } from '@/auth/utilities/clinicStaffAssignment'
import type { Clinic, Doctor } from '@/payload-types'
import { CONTENT_LOCALES, type ContentLocale } from '@/utilities/contentLocalization'
import { taskId } from './taskInputs'
import { McpTaskError } from './taskTools'

export const doctorTarget = z.strictObject({ clinicId: taskId, doctorId: taskId })
export const doctorLocale = z.enum(CONTENT_LOCALES)
export const doctorRevision = z.string().regex(/^[0-9a-f]{64}$/)

export async function readDoctorClinic(req: PayloadRequest, clinicId: number) {
  const clinic = await req.payload.findByID({
    collection: 'clinics',
    id: clinicId,
    select: { name: true, status: true },
    depth: 0,
    overrideAccess: false,
    req,
  })

  const publicDoctorIds = new Set<number>()
  if (clinic.status === 'approved') {
    const { active } = await readClinicPairs({ payload: req.payload, req, clinicIds: [clinicId] })
    for (const pair of active) publicDoctorIds.add(pair.doctorId)
  }
  return { ...clinic, publicDoctorIds }
}
type DoctorClinic = Pick<Clinic, 'id' | 'name' | 'status'> & { publicDoctorIds: ReadonlySet<number> }
type DoctorIdentity = Pick<Doctor, 'id' | 'active' | 'fullName'>
type DoctorProfile = Pick<
  Doctor,
  | 'id'
  | 'active'
  | 'fullName'
  | 'title'
  | 'firstName'
  | 'lastName'
  | 'gender'
  | 'qualifications'
  | 'languages'
  | 'experienceYears'
  | 'localizedBiography'
  | 'biography'
  | 'profileImage'
  | 'updatedAt'
>

export function doctorIdentity(clinic: DoctorClinic, doctor: DoctorIdentity) {
  return {
    clinicId: clinic.id,
    doctorId: doctor.id,
    fullName: doctor.fullName,
    active: doctor.active,
    isPubliclyVisible: doctor.active && clinic.publicDoctorIds.has(doctor.id),
  }
}

export function doctorProfileState(clinic: DoctorClinic, doctor: DoctorProfile, locale?: ContentLocale) {
  return {
    ...doctorIdentity(clinic, doctor),
    clinicName: clinic.name,
    clinicStatus: clinic.status,
    locale: locale ?? null,
    title: doctor.title ?? null,
    firstName: doctor.firstName,
    lastName: doctor.lastName,
    gender: doctor.gender,
    qualifications: doctor.qualifications,
    languages: doctor.languages,
    experienceYears: doctor.experienceYears ?? null,
    ...(locale ? { biography: doctor.localizedBiography ?? null } : {}),
    ...(locale === 'en' ? { legacyEnglishBiography: doctor.biography ?? null } : {}),
  }
}

export function getDoctorRevision(clinic: DoctorClinic, doctor: DoctorProfile, locale?: ContentLocale) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        doctorProfileState(clinic, doctor, locale),
        clinicAssignmentRelationId(doctor.profileImage),
        doctor.updatedAt,
      ]),
    )
    .digest('hex')
}

export async function readScopedDoctor(
  req: PayloadRequest,
  target: z.infer<typeof doctorTarget>,
  locale?: ContentLocale,
) {
  const { clinicId, doctorId } = target
  const clinic = await readDoctorClinic(req, clinicId)
  const {
    docs: [doctor],
  } = await req.payload.find({
    collection: 'doctors',
    where: { id: { equals: doctorId }, clinic: { equals: clinicId } },
    select: {
      active: true,
      fullName: true,
      title: true,
      firstName: true,
      lastName: true,
      gender: true,
      qualifications: true,
      languages: true,
      experienceYears: true,
      localizedBiography: true,
      biography: true,
      profileImage: true,
      updatedAt: true,
    },
    depth: 0,
    limit: 1,
    pagination: false,
    locale,
    fallbackLocale: false,
    overrideAccess: false,
    req,
  })
  if (!doctor) throw new McpTaskError('invalid_input')
  return { clinic, doctor, revision: getDoctorRevision(clinic, doctor, locale) }
}
