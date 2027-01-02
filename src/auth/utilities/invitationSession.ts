export async function invitationBinding({ subject, sessionId }: { subject: string; sessionId: string }) {
  const bytes = new TextEncoder().encode(JSON.stringify([subject, sessionId]))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function isInvitationBinding(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}
