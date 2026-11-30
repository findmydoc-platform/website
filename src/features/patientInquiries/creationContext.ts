export type PatientInquiryCreationContext =
  | { kind: 'guest' }
  | {
      account: {
        id: string
        email: string
        firstName: string
        lastName: string
        phoneNumber: string
      }
      kind: 'authenticated'
      loginHref: string
    }
