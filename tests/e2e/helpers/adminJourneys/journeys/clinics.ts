import { expect } from '@playwright/test'

import { prepareClinicApproval } from '../../adminFixtures'
import { openAdminTab, selectComboboxOption } from '../../adminUI'
import type { AdminJourneyDefinition, AdminJourneyStep } from '../types'
import { createCollectionCreateFragment, defineJourneySteps } from '../fragments'
import {
  createAssertFieldValueStep,
  createAssertClinicApprovalValidationStep,
  createEnsureIncompleteClinicStep,
  createFillClinicApprovalRequirementsStep,
  createFillClinicDraftStep,
  createOpenDocumentPageStep,
  createOpenTabStep,
  createSaveDocumentStep,
  createSelectClinicApprovedStep,
} from '../steps'

type RecordId = number | string

type ClinicDraftJourneyState = {
  clinicId?: string
  clinicName: string
}

type ClinicApprovalJourneyState = {
  clinicId?: RecordId
  clinicName: string
}

const inspectSavedClinicApprovalRequirementsStep: AdminJourneyStep<ClinicApprovalJourneyState> = {
  checkpoint: {
    label: 'Clinic approval requirements complete',
    screenshotSlug: 'clinic-approval-requirements-complete',
  },
  collections: ['clinics'],
  kind: 'assertion',
  label: 'Verify the saved clinic has no stale approval errors',
  run: async ({ page }) => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await openAdminTab(page, 'Details & Status')
    await expect(page.locator('.requirements-checklist--success [aria-live=polite]')).toBeVisible()
    await expect(page.getByText('The following fields are invalid')).toHaveCount(0)
  },
  stepId: 'inspect-saved-approval-requirements',
}

export const clinicApprovalJourney: AdminJourneyDefinition<ClinicApprovalJourneyState> = {
  createState: () => ({
    clinicId: undefined,
    clinicName: '',
  }),
  description: 'Approve a pending clinic with visible conditional requirements and field validation.',
  journeyId: 'admin.clinics.approve-pending',
  metadata: {
    collections: ['clinics'],
    consumers: ['regression', 'capture'],
    entrypoints: ['document-page'],
    riskTags: ['clinic-approval', 'conditional-validation'],
  },
  persona: 'admin',
  steps: defineJourneySteps<ClinicApprovalJourneyState>([
    createEnsureIncompleteClinicStep({ stepId: 'ensure-incomplete-clinic' }),
    createOpenDocumentPageStep({
      collectionSlug: 'clinics',
      label: 'Open the pending clinic document',
      recordIdField: 'clinicId',
      stepId: 'open-pending-clinic',
    }),
    createOpenTabStep({
      label: 'Register clinic address fields for inline validation',
      stepId: 'open-clinic-address',
      tabLabel: 'Address',
    }),
    createOpenTabStep({
      label: 'Open clinic status details',
      stepId: 'open-clinic-status',
      tabLabel: 'Details & Status',
    }),
    createSelectClinicApprovedStep({
      stepId: 'select-approved-status',
      checkpoint: {
        label: 'Approval checklist with missing values',
        screenshotSlug: 'clinic-approval-requirements-missing',
      },
    }),
    createAssertClinicApprovalValidationStep({
      stepId: 'assert-approval-validation',
      checkpoint: {
        label: 'Clinic approval inline validation',
        screenshotSlug: 'clinic-approval-inline-validation',
      },
    }),
    {
      stepId: 'prepare-gallery-hours-and-pair',
      kind: 'api-fixture',
      label: 'Prepare opening hours, a gallery image and an active doctor and offer',
      requiresState: ['clinicId'],
      run: async ({ request, state, page }) => {
        if (!state.clinicId) throw new Error('Missing clinic ID')
        await prepareClinicApproval(request, state.clinicId)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await openAdminTab(page, 'Details & Status')
        await selectComboboxOption(page, 'Status', 'Approved')
        await openAdminTab(page, 'Address')
      },
    },
    createFillClinicApprovalRequirementsStep({
      stepId: 'fill-approval-requirements',
    }),
    createSaveDocumentStep({
      collectionSlug: 'clinics',
      label: 'Save the approved clinic',
      recordIdField: 'clinicId',
      stepId: 'save-approved-clinic',
    }),
    inspectSavedClinicApprovalRequirementsStep,
  ]),
}

export const clinicCreateDraftJourney: AdminJourneyDefinition<ClinicDraftJourneyState> = {
  createState: () => ({
    clinicId: undefined,
    clinicName: `E2E Clinic ${Date.now()}`,
  }),
  description: 'Create a draft clinic from the admin UI.',
  journeyId: 'admin.clinics.create-draft',
  metadata: {
    collections: ['clinics'],
    consumers: ['smoke', 'capture'],
    entrypoints: ['collection-create'],
    riskTags: ['clinic-create', 'admin-crud'],
  },
  persona: 'admin',
  steps: createCollectionCreateFragment<ClinicDraftJourneyState, 'clinicId'>({
    afterSave: [
      createAssertFieldValueStep({
        expectedValue: (state) => state.clinicName,
        fieldLabel: 'Name',
        label: 'Verify the clinic draft stays visible after save',
        stepId: 'assert-clinic-name',
      }),
    ],
    collectionSlug: 'clinics',
    fill: createFillClinicDraftStep({
      stepId: 'fill-clinic-form',
      checkpoint: {
        label: 'Clinic form filled',
        screenshotSlug: 'clinic-form-filled',
      },
    }),
    open: {
      label: 'Open the clinic create page',
      stepId: 'open-create-page',
      checkpoint: {
        label: 'Clinic create page',
        screenshotSlug: 'clinic-create-page',
      },
    },
    recordIdField: 'clinicId',
    save: {
      label: 'Save the clinic draft',
      stepId: 'save-clinic',
      checkpoint: {
        label: 'Clinic saved',
        screenshotSlug: 'clinic-saved',
      },
    },
  }),
}
