import { clinicGalleryGrantSection, clinicGalleryTools } from './clinicGallery'
import { clinicOnboardingGrantSection, clinicOnboardingTools } from './clinicOnboarding'
import { clinicProfileGrantSection, clinicProfileTools } from './clinicProfileTools'
import { clinicReferenceCatalogs } from './clinicReferenceCatalogs'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import {
  doctorAssignmentGrantSection,
  doctorAssignmentManageActions,
  doctorAssignmentReadActions,
  removeDoctorAssignment,
} from './doctorAssignments'
import {
  doctorImageFileTools,
  doctorImageGrantSection,
  doctorImageManageActions,
  doctorImageReadActions,
} from './doctorImages'
import { doctorProfileGrantSection, doctorProfileManageActions, doctorProfileReadActions } from './doctorProfileTools'
import { editorialReferenceCatalogs } from './editorialReferenceCatalogs'
import { uploadEditorialImageTool } from './editorialImageTool'
import { managePostDraft, postEditorialGrantSection } from './mcpPostDrafts'
import { publishPost } from './mcpPostPublication'
import { readPosts } from './mcpPostReads'
import { defineReferenceData } from './referenceData'
import { reviewCasesGrantSection, reviewCasesTool } from './reviewCases'
import { reviewSearchGrantSection, reviewSearchTool } from './reviewSearch'
import { specialtyReferenceCatalogs } from './specialtyReferenceCatalogs'
import { defineGroupedTaskTool } from './taskTools'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...clinicReferenceCatalogs,
  ...specialtyReferenceCatalogs,
  ...treatmentReferenceCatalogs,
  ...editorialReferenceCatalogs,
})

const readClinicDoctors = defineGroupedTaskTool(
  'readClinicDoctors',
  'Read doctors and their related records within a selected clinic. The selected action determines the result and revision.',
  { ...doctorProfileReadActions, ...doctorAssignmentReadActions, ...doctorImageReadActions },
)
const manageDoctorProfile = defineGroupedTaskTool(
  'manageDoctorProfile',
  'Manage a doctor profile within a selected clinic. Read fresh state before retrying an indeterminate write. After a conflict, read again and show an updated preview before requesting confirmation.',
  { ...doctorProfileManageActions, ...doctorAssignmentManageActions, ...doctorImageManageActions },
)

export const mcpTaskGrantSections = [
  clinicOnboardingGrantSection,
  clinicGalleryGrantSection,
  clinicProfileGrantSection,
  clinicTreatmentGrantSection,
  doctorProfileGrantSection,
  doctorAssignmentGrantSection,
  doctorImageGrantSection,
  postEditorialGrantSection,
  referenceData.grantSection,
  reviewSearchGrantSection,
  reviewCasesGrantSection,
]
export const mcpTaskTools = [
  ...clinicOnboardingTools,
  ...clinicGalleryTools,
  ...clinicProfileTools,
  ...clinicTreatmentTools,
  ...doctorImageFileTools,
  readClinicDoctors,
  manageDoctorProfile,
  removeDoctorAssignment,
  readPosts,
  managePostDraft,
  publishPost,
  uploadEditorialImageTool,
  referenceData.tool,
  reviewSearchTool,
  reviewCasesTool,
]
