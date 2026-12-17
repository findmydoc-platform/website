import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { doctorProfileGrantSection, doctorProfileManageActions, doctorProfileReadActions } from './doctorProfileTools'
import { defineGroupedTaskTool } from './taskTools'
import { defineReferenceData } from './referenceData'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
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

export const mcpTaskGrantSections = [clinicTreatmentGrantSection, doctorProfileGrantSection, referenceData.grantSection]
export const mcpTaskTools = [...clinicTreatmentTools, readClinicDoctors, manageDoctorProfile, referenceData.tool]
