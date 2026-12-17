import type { CollapsibleField, Field, GroupField } from 'payload'

import { editorialImageGrantField } from './editorialImageGrants'
import { uploadEditorialImageTool } from './editorialImageTool'
import type { TaskGrantSection } from './taskTools'

type GrantCopy = {
  label: string
  description: string
}

const clinicProfileCopy: Record<string, GrantCopy> = {
  find: {
    label: 'Read clinic profiles',
    description: 'View profile details and public listing status.',
  },
  create: {
    label: 'Create clinic profiles directly',
    description: 'Create a standalone profile. Use Onboarding to include the first staff member.',
  },
  update: {
    label: 'Edit clinic profiles',
    description: 'Change address, opening hours, website and other public details.',
  },
}

const postCopy: Record<string, GrantCopy> = {
  find: {
    label: 'Read posts',
    description: 'Find posts and read available drafts.',
  },
  create: {
    label: 'Create posts',
    description: 'Start a German draft or create a post directly.',
  },
  update: {
    label: 'Edit and publish posts',
    description: 'Revise drafts and publish the selected language.',
  },
}

// Preserve existing columns during rollout. Only task grants authorize onboarding calls.
const legacyClinicOnboardingGrants: GroupField = {
  name: 'clinicOnboarding',
  type: 'group',
  admin: { hidden: true },
  fields: ['read', 'create', 'correct', 'decide'].map((name) => ({
    name,
    type: 'checkbox',
    defaultValue: false,
  })),
}

const permissionComponents = '@/app/(payload)/components/McpPermissionFields'

function permissionSection(
  label: GrantCopy['label'],
  hint: string,
  group: GroupField,
  fields: Field[] = [group],
  copy?: Record<string, GrantCopy>,
): CollapsibleField {
  const describedGroup: GroupField = {
    ...group,
    label: false,
    admin: {
      ...group.admin,
      components: { ...group.admin?.components, Field: `${permissionComponents}#McpPermissionGroup` },
    },
    fields: group.fields.map((field) => {
      if (field.type !== 'checkbox') return field
      const text = copy?.[field.name]
      return {
        ...field,
        ...(text ? { label: text.label } : {}),
        admin: {
          ...field.admin,
          ...(text ? { description: text.description } : {}),
          components: { ...field.admin?.components, Field: `${permissionComponents}#McpPermissionCheckbox` },
        },
      }
    }),
  }
  return {
    type: 'collapsible',
    label,
    fields: fields.map((field) => (field === group ? describedGroup : field)),
    admin: {
      description: hint,
      components: { Field: `${permissionComponents}#McpPermissionSection` },
    },
  }
}

function workflowSection(
  field: CollapsibleField,
  label: GrantCopy['label'],
  hint: string,
  sections: CollapsibleField[],
): CollapsibleField {
  return {
    ...field,
    label,
    fields: sections,
    admin: {
      ...field.admin,
      description: hint,
      initCollapsed: true,
      components: { ...field.admin?.components, Field: `${permissionComponents}#McpPermissionSection` },
    },
  }
}

export function buildMcpApiKeyFields(
  fields: Field[],
  customToolGrantAliases: ReadonlySet<string>,
  taskSections: readonly TaskGrantSection[],
): Field[] {
  const hiddenCustomTools = new Set([...customToolGrantAliases, uploadEditorialImageTool.name])

  // Payload emits one top-level collapsible per collection and one separate group for custom tools.
  const legacyFields = fields.map<Field>((field) => {
    if (field.type !== 'collapsible') return field
    const group = field.fields.find(
      (child): child is GroupField & { name: string } =>
        child.type === 'group' && 'name' in child && typeof child.name === 'string',
    )
    if (!group) return field

    if (group.name === 'clinics') {
      return workflowSection(
        field,
        'Clinic profiles',
        'Public listing approval stays in Payload Admin. The onboarding decision governs Dashboard access.',
        [
          permissionSection(
            'Profile care',
            'Edit a profile as soon as it exists, even while the application is open.',
            group,
            field.fields,
            clinicProfileCopy,
          ),
        ],
      )
    }

    if (group.name === 'posts') {
      return workflowSection(
        field,
        'Blog posts',
        'Publish German and English independently. Grant image uploads separately.',
        [
          permissionSection(
            'Posts',
            'Start drafts in German. Add English to the same post when available.',
            group,
            field.fields,
            postCopy,
          ),
          permissionSection(
            'Images',
            'Use the returned image ID to attach the asset to a draft.',
            editorialImageGrantField,
          ),
        ],
      )
    }

    if (group.name === 'payload-mcp-tool') {
      const customTools: GroupField = {
        ...group,
        fields: group.fields
          .filter((child) => child.type !== 'checkbox' || !hiddenCustomTools.has(child.name))
          .map((child) => (child.type === 'checkbox' ? { ...child, defaultValue: false } : child)),
      }
      return { ...field, fields: field.fields.map((child) => (child === group ? customTools : child)) }
    }

    return field
  })

  const workflowFields = taskSections.map<CollapsibleField>(({ name, label, description, grants }) => {
    const group: GroupField = {
      name,
      type: 'group',
      fields: Object.entries(grants).map(([fieldName, { label, description }]) => ({
        name: fieldName,
        type: 'checkbox',
        label,
        defaultValue: false,
        admin: { description },
      })),
    }
    const section = permissionSection(label, description, group)
    return { ...section, label, admin: { ...section.admin, initCollapsed: true } }
  })

  return [...legacyFields, legacyClinicOnboardingGrants, ...workflowFields]
}
