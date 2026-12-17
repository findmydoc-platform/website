import { clinicTreatmentGrantSection, clinicTreatmentTools } from './clinicTreatments'
import { editorialReferenceCatalogs } from './editorialReferenceCatalogs'
import { uploadEditorialImageTool } from './editorialImageTool'
import { managePostDraft, postEditorialGrantSection } from './mcpPostDrafts'
import { publishPost } from './mcpPostPublication'
import { readPosts } from './mcpPostReads'
import { defineReferenceData } from './referenceData'
import { treatmentReferenceCatalogs } from './treatmentReferenceCatalogs'

const referenceData = defineReferenceData({
  ...treatmentReferenceCatalogs,
  ...editorialReferenceCatalogs,
})

export const mcpTaskGrantSections = [clinicTreatmentGrantSection, postEditorialGrantSection, referenceData.grantSection]
export const mcpTaskTools = [
  ...clinicTreatmentTools,
  readPosts,
  managePostDraft,
  publishPost,
  uploadEditorialImageTool,
  referenceData.tool,
]
