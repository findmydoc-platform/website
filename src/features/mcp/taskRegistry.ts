import { clinicGalleryGrantSection, clinicGalleryTools } from './clinicGallery'
import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { defineReferenceData } from './referenceData'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...treatmentReferenceCatalogs,
})

export const mcpTaskGrantSections = [clinicGalleryGrantSection, clinicTreatmentGrantSection, referenceData.grantSection]
export const mcpTaskTools = [...clinicGalleryTools, ...clinicTreatmentTools, referenceData.tool]
