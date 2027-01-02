export type ContactFormFields = {
  firstName: string
  lastName: string
  phoneNumber: string
  email: string
  treatmentTimeline: string
  preferredContactWindow: string
  note: string
  consentAccepted: boolean
  accountAuthorization?: boolean
}

export type ContactFormSelectionError = 'pair' | 'doctor' | 'selection' | 'treatment' | null
