import { clinicGalleryGrantSection, clinicGalleryTools } from './clinicGallery'
import { clinicOnboardingGrantSection, clinicOnboardingTools } from './clinicOnboarding'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { doctorProfileGrantSection, doctorProfileManageActions, doctorProfileReadActions } from './doctorProfileTools'
import { defineGroupedTaskTool } from './taskTools'
import { defineReferenceData } from './referenceData'
import { specialtyReferenceCatalogs } from './specialtyReferenceCatalogs'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...specialtyReferenceCatalogs,
  ...treatmentReferenceCatalogs,
})

const readClinicDoctors = defineGroupedTaskTool(
  'readClinicDoctors',
  'List doctors within a selected clinic or read one in the chosen language with its current revision.',
  { ...doctorProfileReadActions },
)
const manageDoctorProfile = defineGroupedTaskTool(
  'manageDoctorProfile',
  'Manage a doctor profile within a selected clinic. Read fresh state before retrying an indeterminate write. After a conflict, read again and show an updated preview before requesting confirmation.',
  { ...doctorProfileManageActions },
)

export const mcpTaskGrantSections = [
  clinicOnboardingGrantSection,
  clinicGalleryGrantSection,
  clinicTreatmentGrantSection,
  doctorProfileGrantSection,
  referenceData.grantSection,
]
export const mcpTaskTools = [
  ...clinicOnboardingTools,
  ...clinicGalleryTools,
  ...clinicTreatmentTools,
  readClinicDoctors,
  manageDoctorProfile,
  referenceData.tool,
]
