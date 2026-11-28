import {
  patientInquiriesMetadata,
  renderPatientInquiryDetail,
  type PatientInquiryDetailProps,
} from '@/app/(frontend)/patient/inquiries/PatientInquiriesRoute'

export const dynamic = 'force-dynamic'

export function generateMetadata() {
  return patientInquiriesMetadata('de', 'detail')
}

export default function Page(props: PatientInquiryDetailProps) {
  return renderPatientInquiryDetail('de', props)
}
