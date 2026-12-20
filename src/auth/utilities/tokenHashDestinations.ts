export const tokenHashDestinations = {
  invite: '/auth/invite/complete',
  recovery: '/auth/password/reset/complete',
} as const

export type TokenHashFlow = keyof typeof tokenHashDestinations
