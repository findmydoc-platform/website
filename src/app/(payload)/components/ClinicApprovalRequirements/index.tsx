'use client'

import { useFormFields } from '@payloadcms/ui'
import type { GenericErrorProps } from 'payload'

import { openingHoursDayNames } from '@/collections/clinics/openingHours'
import { firstApprovalRequirements, clinicApprovalRequirementSet } from '@/collections/clinics/approvalRequirements'
import { RequirementsChecklist } from '@/app/(payload)/components/RequirementsChecklist'
import { ConditionalRequirementFieldError } from '@/app/(payload)/components/ConditionalRequirementFieldError'

const operational = Object.values(firstApprovalRequirements)
const requirements = [...clinicApprovalRequirementSet.requirements, ...operational]
type Fields = Record<string, { value?: unknown; initialValue?: unknown }>
function readField(fields: Fields, path: string) {
  if (path !== 'openingHours') return fields[path]?.value
  if (fields.openingHours?.value) return fields.openingHours.value
  return Object.fromEntries(
    openingHoursDayNames.map((day) => [
      day,
      Object.fromEntries(
        ['isClosed', 'opensAt', 'closesAt'].map((key) => [key, fields[`openingHours.${day}.${key}`]?.value]),
      ),
    ]),
  )
}

export function ClinicApprovalRequirementError(props: GenericErrorProps) {
  const requirement = requirements.find(({ path }) => path === props.path)
  const fieldState = useFormFields(([fields]) => ({
    status: fields.status?.value,
    previous: fields.status?.initialValue,
    value: props.path ? readField(fields, props.path) : undefined,
  }))

  if (!requirement) {
    return <ConditionalRequirementFieldError {...props} conditionalMessage="" isMissing={false} />
  }

  return (
    <ConditionalRequirementFieldError
      {...props}
      conditionalMessage={requirement.message}
      isMissing={
        fieldState.status === 'approved' &&
        (!operational.includes(requirement) || fieldState.previous !== 'approved') &&
        !requirement.valueIsPresent(fieldState.value)
      }
    />
  )
}

export function ClinicApprovalRequirements() {
  const formSnapshot = useFormFields(([fields]) => ({
    status: fields.status?.value,
    firstApproval: fields.status?.initialValue !== 'approved',
    approvalErrors: ['openingHours', 'profileGallery', 'status'].flatMap((path) => {
      const field = fields[path]
      return field?.valid === false && field.errorMessage
        ? [{ id: path, label: field.errorMessage, status: 'incomplete' as const }]
        : []
    }),
    values: requirements.map((requirement) => readField(fields, requirement.path)),
  }))

  const items = (
    formSnapshot.firstApproval && formSnapshot.status === 'approved'
      ? requirements
      : clinicApprovalRequirementSet.requirements
  ).map((requirement, index) => ({
    id: requirement.path,
    label: requirement.label,
    status: requirement.valueIsPresent(formSnapshot.values[index]) ? ('complete' as const) : ('incomplete' as const),
  }))

  return (
    <RequirementsChecklist
      inactiveSummary="These values become required when the clinic status is Approved."
      isEnforced={formSnapshot.status === 'approved'}
      items={
        formSnapshot.status === 'approved'
          ? [
              ...items.filter((item) => !formSnapshot.approvalErrors.some((error) => error.id === item.id)),
              ...formSnapshot.approvalErrors,
            ]
          : items
      }
      completeSummary="The form fields are complete. Approval also checks published images and active assignments."
      title="Approval requirements"
    />
  )
}
