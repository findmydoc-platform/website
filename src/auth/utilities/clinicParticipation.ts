// Null is the additive-migration compatibility state for clinics already authorized by the old model.
export const isClinicParticipationApproved = (clinic: {
  deletedAt?: unknown
  participationStatus?: unknown
  status?: unknown
}): boolean =>
  !clinic.deletedAt &&
  clinic.status !== 'rejected' &&
  (clinic.participationStatus === 'approved' || (clinic.participationStatus == null && clinic.status === 'approved'))
