import { clinicGalleryGrantSection, clinicGalleryTools } from './clinicGallery'
import { clinicOnboardingGrantSection, clinicOnboardingTools } from './clinicOnboarding'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { defineReferenceData } from './referenceData'
import { specialtyReferenceCatalogs } from './specialtyReferenceCatalogs'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...specialtyReferenceCatalogs,
  ...treatmentReferenceCatalogs,
})

export const mcpTaskGrantSections = [
  clinicOnboardingGrantSection,
  clinicGalleryGrantSection,
  clinicTreatmentGrantSection,
  referenceData.grantSection,
]
export const mcpTaskTools = [
  ...clinicOnboardingTools,
  ...clinicGalleryTools,
  ...clinicTreatmentTools,
  referenceData.tool,
]
