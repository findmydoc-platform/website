import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { defineReferenceData } from './referenceData'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...treatmentReferenceCatalogs,
})

export const mcpTaskGrantSections = [clinicTreatmentGrantSection, referenceData.grantSection]
export const mcpTaskTools = [...clinicTreatmentTools, referenceData.tool]
