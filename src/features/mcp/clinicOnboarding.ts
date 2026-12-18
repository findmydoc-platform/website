import { z } from 'zod'
import { findEligibleClinicOnboardingStaff } from '@/features/clinicOnboarding/existingStaff'
import { applicationRevisionSchema, onboardingRejectionReasonSchema } from '@/features/clinicOnboarding/adminDecision'
import { approveClinicOnboarding, rejectClinicOnboarding } from '@/features/clinicOnboarding/decideApplication'
import { clinicContactRoles } from '@/collections/common/selectionOptions'
import {
  clinicApplicationWebsiteError,
  validateClinicApplicationWebsite,
} from '@/collections/clinicApplications/validation'
import { isValidEmail, normalizeEmail } from '@/auth/utilities/emailNormalization'
import {
  correctClinicOnboarding,
  McpOnboardingError,
  readClinicOnboarding,
  stageClinicOnboarding,
} from '@/features/clinicOnboarding/stagedApplication'
import { taskId } from './taskInputs'
import { defineTaskAction, defineTaskTool, type TaskGrantSection } from './taskTools'

export const clinicOnboardingGrantSection = {
  name: 'clinicOnboardingTasks',
  label: 'Clinic onboarding',
  description: 'Manage applications and decide Dashboard participation for unpublished clinics.',
  grants: {
    read: {
      label: 'Read applications',
      description: 'View intake and status. Find eligible existing staff accounts.',
    },
    create: {
      label: 'Stage an application',
      description: 'Stage an unpublished profile with a website, main specialty and first staff member.',
    },
    correct: {
      label: 'Correct an open application',
      description: 'Update intake details or the staff selection before a decision.',
    },
    decide: {
      label: 'Decide applications',
      description: 'Approve or reject Dashboard access. Approval starts account setup or links existing staff.',
    },
  },
} satisfies TaskGrantSection

const requiredText = z.string().trim().min(1).max(200)
const website = z
  .string()
  .trim()
  .max(2_048)
  .url()
  .refine((value) => validateClinicApplicationWebsite(value) === true, clinicApplicationWebsiteError)
const contactEmail = z.string().max(254).transform(normalizeEmail).refine(isValidEmail, 'Enter a valid email address.')
const intake = z.strictObject({
  clinicName: requiredText,
  clinicWebsite: website,
  medicalSpecialtyIds: z.array(taskId).min(1).max(100),
  contactFirstName: requiredText,
  contactLastName: requiredText,
  contactEmail,
  contactRole: z.enum(clinicContactRoles),
})
const applicationIdInput = z.strictObject({ applicationId: taskId })
const decisionInput = applicationIdInput.extend({
  applicationRevision: applicationRevisionSchema,
})
const correctionInput = intake.partial().extend({ ...applicationIdInput.shape, clinicStaffId: taskId.optional() })
const stageInput = intake.partial({ contactFirstName: true, contactLastName: true, contactEmail: true }).extend({
  requestKey: z.string().trim().min(1).max(200),
  staffMode: z.enum(['new_account', 'existing_account']),
  clinicStaffId: taskId.optional(),
})

export const clinicOnboardingTools = [
  defineTaskTool(
    'readClinicOnboarding',
    'Read staged intake and current statuses. A null clinicGroupId means the clinic is independent.',
    defineTaskAction(['clinicOnboardingTasks.read'], applicationIdInput, readClinicOnboarding),
  ),
  defineTaskTool(
    'findEligibleClinicOnboardingStaff',
    'Look up an activated, unassigned staff account by exact email and return its ID for explicit selection.',
    defineTaskAction(
      ['clinicOnboardingTasks.read'],
      z.strictObject({ email: contactEmail }),
      findEligibleClinicOnboardingStaff,
    ),
  ),
  defineTaskTool(
    'stageClinicOnboarding',
    'Stage a pending clinic application and unpublished clinic. Select a new first staff account or an existing account by ID. Reuse the request key when retrying.',
    defineTaskAction(
      ['clinicOnboardingTasks.create'],
      stageInput,
      (req, { staffMode, clinicStaffId, contactEmail, contactFirstName, contactLastName, ...details }) => {
        if (staffMode === 'existing_account') {
          if (!clinicStaffId || contactEmail !== undefined) {
            throw new McpOnboardingError('Select an existing staff account by ID.', 400)
          }
          return stageClinicOnboarding(req, { ...details, staffMode, clinicStaffId, contactFirstName, contactLastName })
        }
        if (clinicStaffId !== undefined || !contactEmail || !contactFirstName || !contactLastName) {
          throw new McpOnboardingError('Provide the new staff member’s first name, last name and email.', 400)
        }
        return stageClinicOnboarding(req, { ...details, staffMode, contactEmail, contactFirstName, contactLastName })
      },
      { write: true },
    ),
  ),
  defineTaskTool(
    'correctClinicOnboarding',
    'Correct an open clinic onboarding application. Use clinicStaffId to change an existing-account selection.',
    defineTaskAction(
      ['clinicOnboardingTasks.correct'],
      correctionInput,
      (req, { applicationId, ...details }) => {
        if (!Object.values(details).some((value) => value !== undefined)) {
          throw new McpOnboardingError('Provide at least one detail to correct.', 400)
        }
        return correctClinicOnboarding(req, { applicationId, ...details })
      },
      { write: true },
    ),
  ),
  defineTaskTool(
    'approveClinicOnboarding',
    'Read the application first. Show the clinic, first staff selection and effects of approval in chat and ask for confirmation before calling. Approval grants Dashboard participation and starts account setup or links existing staff. Use the latest application revision, including when retrying account setup.',
    defineTaskAction(['clinicOnboardingTasks.decide'], decisionInput, approveClinicOnboarding, { write: true }),
  ),
  defineTaskTool(
    'rejectClinicOnboarding',
    'Read the application first. Show the clinic and reason for rejecting Dashboard participation in chat and ask for confirmation before calling. Reject the reviewed application revision and record the reason.',
    defineTaskAction(
      ['clinicOnboardingTasks.decide'],
      decisionInput.extend({ reason: onboardingRejectionReasonSchema }),
      rejectClinicOnboarding,
      { write: true },
    ),
  ),
]
