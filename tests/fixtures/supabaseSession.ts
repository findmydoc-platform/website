export function syntheticSessionClaims(
  subject?: string,
  method = 'password',
  sessionId = '13dabbd1-57d5-4e56-8298-9254fb93c77d',
) {
  if (!subject) return { data: null, error: { status: 401 } }
  return {
    data: {
      claims: {
        sub: subject,
        aud: 'authenticated',
        role: 'authenticated',
        session_id: sessionId,
        amr: [{ method, timestamp: Math.floor(Date.now() / 1000) }],
      },
    },
    error: null,
  }
}

export function syntheticBearerSession(users: ReadonlyMap<string, { subject: string }>) {
  return {
    getSession: async () => ({ data: { session: null }, error: null }),
    getClaims: async (token: string) => syntheticSessionClaims(users.get(token)?.subject),
  }
}
