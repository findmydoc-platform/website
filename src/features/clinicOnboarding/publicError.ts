import { APIError } from 'payload'

export class McpOnboardingError extends APIError {
  constructor(
    message: string,
    status: number,
    readonly reason:
      'precondition' | 'stale_revision' | 'missing_contact_given_name' | 'staff_ineligible' = 'precondition',
  ) {
    super(message, status, undefined, true)
  }
}
