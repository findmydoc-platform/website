import type { Access } from 'payload'

// Platform staff is a direct Payload principal.
export const isPlatformStaff: Access = ({ req: { user } }) => {
  return Boolean(user && user.collection === 'platformStaff')
}
