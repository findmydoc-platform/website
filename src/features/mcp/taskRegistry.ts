import {
  doctorImageFileTools,
  doctorImageGrantSection,
  doctorImageManageActions,
  doctorImageReadActions,
} from './doctorImages'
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
  'Read doctors and their related records within a selected clinic. The selected action determines the result and revision.',
  { ...doctorProfileReadActions, ...doctorImageReadActions },
)
const manageDoctorProfile = defineGroupedTaskTool(
  'manageDoctorProfile',
  'Manage a doctor profile within a selected clinic. Read fresh state before retrying an indeterminate write. After a conflict, read again and show an updated preview before requesting confirmation.',
  { ...doctorProfileManageActions, ...doctorImageManageActions },
)

export const mcpTaskGrantSections = [
  clinicOnboardingGrantSection,
  clinicGalleryGrantSection,
  clinicTreatmentGrantSection,
  doctorProfileGrantSection,
  doctorImageGrantSection,
  referenceData.grantSection,
]
export const mcpTaskTools = [
  ...clinicOnboardingTools,
  ...clinicGalleryTools,
  ...clinicTreatmentTools,
  ...doctorImageFileTools,
  readClinicDoctors,
  manageDoctorProfile,
  referenceData.tool,
]
