import type { LoginError, LoginRequest, LoginResponse, UserType } from '@/components/organisms/Auth/types/loginTypes'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

function readLoginSuccess(data: unknown, allowedUserTypes: UserType[]): LoginResponse | undefined {
  if (!isRecord(data) || data.success !== true || 'error' in data || 'message' in data || 'details' in data) return

  const { user } = data
  if (!isRecord(user) || !hasText(user.id) || !hasText(user.email)) return
  const { userType } = user
  if (userType !== 'patient' && userType !== 'platform') return
  if (!allowedUserTypes.includes(userType)) return

  const redirectUrl = userType === 'patient' ? '/patient/inquiries' : '/admin'
  if (data.redirectUrl !== redirectUrl) return
  return { success: true, redirectUrl, user: { id: user.id, email: user.email, userType } }
}

function readLoginError(data: unknown): LoginError | undefined {
  if (!isRecord(data) || !hasText(data.error) || 'success' in data || 'redirectUrl' in data || 'user' in data) return

  const failure: LoginError = { error: data.error }
  if (data.message !== undefined) {
    if (!hasText(data.message)) return
    failure.message = data.message
  }
  if (data.details !== undefined) {
    if (!Array.isArray(data.details)) return
    failure.details = []
    for (const detail of data.details) {
      if (!isRecord(detail) || !hasText(detail.message)) return
      if (detail.field !== 'email' && detail.field !== 'password') return
      failure.details.push({ field: detail.field, message: detail.message })
    }
  }
  return failure
}

export async function handleLogin(loginData: LoginRequest): Promise<LoginResponse | LoginError> {
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(loginData),
    })

    const data: unknown = await response.json()

    const failure = { error: 'Authentication failed' }
    if (response.status === 200) return readLoginSuccess(data, loginData.allowedUserTypes) ?? failure
    if (response.status >= 400) return readLoginError(data) ?? failure
    return failure
  } catch {
    return {
      error: 'Network error',
      message: 'Failed to connect to the server. Please try again.',
    }
  }
}
