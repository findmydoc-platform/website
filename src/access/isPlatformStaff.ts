import type { Access, PayloadRequest } from 'payload'

export const isPlatformStaffUser = (user: PayloadRequest['user'] | undefined) => user?.collection === 'platformStaff'

export const isPlatformStaff: Access = ({ req }) => isPlatformStaffUser(req.user)
