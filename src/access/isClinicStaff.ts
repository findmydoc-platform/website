import type { Access } from 'payload'

export const isClinicStaff: Access = ({ req: { user } }) => {
  return Boolean(user && user.collection === 'clinicStaff')
}

export const isOwnClinicStaffProfile: Access = ({ req: { user } }) => {
  if (!user || user.collection !== 'clinicStaff') return false
  return {
    id: {
      equals: user.id,
    },
  }
}
