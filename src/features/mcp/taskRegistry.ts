import { clinicGalleryGrantSection, clinicGalleryTools } from './clinicGallery'
import { clinicOnboardingGrantSection, clinicOnboardingTools } from './clinicOnboarding'
import { clinicProfileGrantSection, clinicProfileTools } from './clinicProfileTools'
import { clinicReferenceCatalogs } from './clinicReferenceCatalogs'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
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
  clinicProfileGrantSection,
  clinicTreatmentGrantSection,
  doctorProfileGrantSection,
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
  readClinicDoctors,
  manageDoctorProfile,
  readPosts,
  managePostDraft,
  publishPost,
  uploadEditorialImageTool,
  referenceData.tool,
  reviewSearchTool,
  reviewCasesTool,
]
