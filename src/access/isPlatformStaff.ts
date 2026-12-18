import type { Access } from 'payload'

export const isPlatformStaff: Access = ({ req: { user } }) => {
  return Boolean(user && user.collection === 'platformStaff')
}
