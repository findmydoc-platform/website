import type { Access } from 'payload'

export const isPatient: Access = ({ req: { user } }) => {
  return Boolean(user && user.collection === 'patients')
}

export const isOwnPatient: Access = ({ req: { user }, id }) => {
  if (!user || user.collection !== 'patients') return false

  if (id) {
    return user.id === id
  }

  return {
    id: {
      equals: user.id,
    },
  }
}
