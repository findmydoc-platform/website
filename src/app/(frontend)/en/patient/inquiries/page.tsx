import {
  patientInquiriesMetadata,
  renderPatientInquiriesIndex,
} from '@/app/(frontend)/patient/inquiries/PatientInquiriesRoute'

export const dynamic = 'force-dynamic'

export function generateMetadata() {
  return patientInquiriesMetadata('en', 'index')
}

export default function Page() {
  return renderPatientInquiriesIndex('en')
}
