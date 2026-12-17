import { z } from 'zod'
import { defineGroupedTaskTool, type defineTaskAction, type TaskGrantSection } from './taskTools'
import { taskId, taskPagination } from './taskInputs'

export type ReferenceCatalogs = Readonly<
  Record<string, { label: string; description: string; action: ReturnType<typeof defineTaskAction> }>
>

export const referenceSearchFields = {
  id: taskId.optional(),
  query: z.string().trim().min(1).max(100).optional(),
  ...taskPagination,
}

export function defineReferenceData(catalogs: ReferenceCatalogs) {
  const entries = Object.entries(catalogs)
  const grantSection: TaskGrantSection = {
    name: 'referenceData',
    label: 'Reference data',
    description: 'Find existing references for use in platform workflows.',
    grants: Object.fromEntries(entries.map(([name, { label, description }]) => [name, { label, description }])),
  }
  const tool = defineGroupedTaskTool(
    'searchReferenceData',
    'Find a reference to use in another workflow. Select a catalog and use the ID returned by that catalog.',
    Object.fromEntries(entries.map(([name, { action }]) => [name, action])),
  )
  return { grantSection, tool }
}
