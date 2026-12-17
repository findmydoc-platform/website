import { clinicOnboardingGrantSection, clinicOnboardingTools } from './clinicOnboarding'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { defineReferenceData } from './referenceData'
import { reviewSearchGrantSection, reviewSearchTool } from './reviewSearch'
import { specialtyReferenceCatalogs } from './specialtyReferenceCatalogs'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...specialtyReferenceCatalogs,
  ...treatmentReferenceCatalogs,
})

export const mcpTaskGrantSections = [
  clinicOnboardingGrantSection,
  clinicTreatmentGrantSection,
  referenceData.grantSection,
  reviewSearchGrantSection,
]
export const mcpTaskTools = [...clinicOnboardingTools, ...clinicTreatmentTools, referenceData.tool, reviewSearchTool]
