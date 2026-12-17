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
import { editorialReferenceCatalogs } from './editorialReferenceCatalogs'
import { uploadEditorialImageTool } from './editorialImageTool'
import { managePostDraft, postEditorialGrantSection } from './mcpPostDrafts'
import { publishPost } from './mcpPostPublication'
import { readPosts } from './mcpPostReads'
import { defineReferenceData } from './referenceData'
import { reviewSearchGrantSection, reviewSearchTool } from './reviewSearch'
import { specialtyReferenceCatalogs } from './specialtyReferenceCatalogs'
import { defineGroupedTaskTool } from './taskTools'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...specialtyReferenceCatalogs,
  ...treatmentReferenceCatalogs,
  ...editorialReferenceCatalogs,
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
  postEditorialGrantSection,
  referenceData.grantSection,
  reviewSearchGrantSection,
]
export const mcpTaskTools = [
  ...clinicOnboardingTools,
  ...clinicGalleryTools,
  ...clinicTreatmentTools,
  ...doctorImageFileTools,
  readClinicDoctors,
  manageDoctorProfile,
  readPosts,
  managePostDraft,
  publishPost,
  uploadEditorialImageTool,
  referenceData.tool,
  reviewSearchTool,
]
