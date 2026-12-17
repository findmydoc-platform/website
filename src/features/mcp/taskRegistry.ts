import { clinicGalleryGrantSection, clinicGalleryTools } from './clinicGallery'
import { clinicOnboardingGrantSection, clinicOnboardingTools } from './clinicOnboarding'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import {
  doctorAssignmentGrantSection,
  doctorAssignmentManageActions,
  doctorAssignmentReadActions,
  removeDoctorAssignment,
} from './doctorAssignments'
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
  'Read clinic doctors or current data for a selected doctor. Select an available action.',
  { ...doctorProfileReadActions, ...doctorAssignmentReadActions },
)
const manageDoctorProfile = defineGroupedTaskTool(
  'manageDoctorProfile',
  'Manage a doctor profile within a selected clinic. Read fresh state before retrying an indeterminate write. After a conflict, read again and show an updated preview before requesting confirmation.',
  { ...doctorProfileManageActions, ...doctorAssignmentManageActions },
)

export const mcpTaskGrantSections = [
  clinicOnboardingGrantSection,
  clinicGalleryGrantSection,
  clinicTreatmentGrantSection,
  doctorProfileGrantSection,
  doctorAssignmentGrantSection,
  referenceData.grantSection,
]
export const mcpTaskTools = [
  ...clinicOnboardingTools,
  ...clinicGalleryTools,
  ...clinicTreatmentTools,
  readClinicDoctors,
  manageDoctorProfile,
  removeDoctorAssignment,
  referenceData.tool,
]
