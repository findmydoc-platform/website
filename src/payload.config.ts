import { installClinicGalleryUploadReplay } from '@/features/clinicDashboard/gallery/uploadReplay'
import { clinicDashboardDoctorEndpoints } from './endpoints/clinicDashboardDoctors'
import { ClinicGroups } from './collections/ClinicGroups'
import { transactionalEmailEventSchema } from './features/transactionalEmail/eventSchema'
import { validateTransactionalEmailStartup } from './features/transactionalEmail/environment'
import { protectAuthActionProtocolStorage } from './auth/actions/protocol/storage'
// storage-adapter-import-placeholder
import { postgresAdapter } from '@payloadcms/db-postgres'
import { de } from '@payloadcms/translations/languages/de'
import { en } from '@payloadcms/translations/languages/en'

import sharp from 'sharp'
import path from 'path'
import { buildConfig, PayloadHandler, type EmailAdapter } from 'payload'
import { initializeUiCopyPreview } from './endpoints/uiCopyPreview'
import { uiCopyAuthorEditorEndpoints } from './endpoints/uiCopyAuthorEditor'
import { storeUiCopyReview } from './endpoints/uiCopyStoreReview'
import { uiCopyPublishedState } from './features/uiCopy/delivery/published'
import { uiCopyReleaseEndpoints } from './endpoints/uiCopyRelease'
import { uiCopyRetentionEndpoints } from './endpoints/uiCopyRetention'
import { cacheRevalidationVisibilityGetHandler } from './endpoints/cacheRevalidationVisibility'
import {
  clinicNotificationCaptureGetHandler,
  clinicNotificationCapturePostHandler,
} from './endpoints/clinicNotificationCapture'
import { clinicDashboardBootstrapGetHandler } from './endpoints/clinicDashboardBootstrap'
import {
  clinicDashboardNotificationsGetHandler,
  clinicDashboardNotificationsReadPostHandler,
} from './endpoints/clinicDashboardNotifications'
import { clinicDashboardReportingGetHandler } from './endpoints/clinicDashboardReporting'
import {
  clinicDashboardProfileDraftDiscardPostHandler,
  clinicDashboardProfileDraftPostHandler,
  clinicDashboardProfileDraftPutHandler,
  clinicDashboardProfileGetHandler,
  clinicDashboardProfilePublishPostHandler,
} from './endpoints/clinicDashboardProfile'
import {
  clinicDashboardTreatmentsGetHandler,
  clinicDashboardTreatmentsPatchHandler,
  clinicDashboardTreatmentsPostHandler,
} from './endpoints/clinicDashboardTreatments'
import {
  clinicDashboardGalleryDiscardPostHandler,
  clinicDashboardGalleryGetHandler,
  clinicDashboardGalleryImageGetHandler,
  clinicDashboardGalleryMediaPostHandler,
  clinicDashboardGalleryPutHandler,
} from './endpoints/clinicDashboardGallery'
import {
  clinicDashboardInquiriesGetHandler,
  clinicDashboardInquiryOpenInventoryGetHandler,
  clinicDashboardInquiryAttachmentDiscardPostHandler,
  clinicDashboardInquiryAttachmentDownloadGetHandler,
  clinicDashboardInquiryAttachmentDraftPostHandler,
  clinicDashboardInquiryAttachmentFinalizePostHandler,
  clinicDashboardInquiryAttachmentPreviewGetHandler,
  clinicDashboardInquiryContactRevealPostHandler,
  clinicDashboardInquiryDetailGetHandler,
  clinicDashboardInquiryMessagesPostHandler,
  clinicDashboardInquiryNotesPostHandler,
  clinicDashboardInquiryReadPositionPutHandler,
  clinicDashboardInquiryStatePatchHandler,
} from './endpoints/clinicDashboardInquiries'
import {
  patientInquiriesGetHandler,
  patientInquiryCreatePostHandler,
  patientInquiryAttachmentDiscardPostHandler,
  patientInquiryAttachmentDownloadGetHandler,
  patientInquiryAttachmentDraftPostHandler,
  patientInquiryAttachmentFinalizePostHandler,
  patientInquiryDetailGetHandler,
  patientInquiryMessagesPostHandler,
  patientInquiryReadPositionPutHandler,
} from './endpoints/patientInquiries'
import {
  clinicInquiryAppealPostHandler,
  clinicInquiryReportPostHandler,
  patientInquiryAppealPostHandler,
  patientInquiryReportPostHandler,
  platformInquiryModerationAccessExpandPostHandler,
  platformInquiryModerationAppealDecisionPostHandler,
  platformInquiryModerationCaseReadPostHandler,
  platformInquiryModerationDecisionPostHandler,
} from './endpoints/inquiryModeration'
import {
  platformInquiryLegalHoldPlacePostHandler,
  platformInquiryLegalHoldReleasePostHandler,
  platformInquiryRetentionAnonymizePostHandler,
  platformInquiryRetentionContentHardDeletePostHandler,
  platformInquiryRetentionCutoverPostHandler,
  platformInquiryRetentionPendingDeletesRecoverPostHandler,
  platformInquiryRetentionPackageHardDeletePostHandler,
  platformInquiryRetentionReviewQueuePostHandler,
} from './endpoints/inquiryRetention'
import { seedPostHandler, seedGetHandler, seedAdvanceHandler, seedRetryHandler } from './endpoints/seed/seedEndpoint'
import { seedChunkTask } from './endpoints/seed/tasks/seedChunkTask'
import { fileURLToPath } from 'url'
import { config as dotenvConfig } from 'dotenv'
import { canRunPayloadJobs } from '@/access/payloadJobs'
import { createPayloadLoggerConfig } from '@/utilities/logging/payloadLogger'
import { installPostSchedulingLogs } from '@/features/postScheduling/logging'
import { createPayloadRuntimePoolConfig, payloadDatabaseAvailabilityAfterError } from '@/features/databaseAvailability'
import { createAdminDashboardConfig } from './dashboard/adminDashboard'

import { TransactionalEmailOutbox } from './collections/TransactionalEmailOutbox'
import { TransactionalEmailEvents } from './collections/TransactionalEmailEvents'

// Import Collections
import { AuthActions } from './collections/AuthActions'
import { RecoveryRequestEvents } from './collections/RecoveryRequestEvents'
import { Categories } from './collections/Categories'
import { PlatformContentMedia } from './collections/PlatformContentMedia'
import { Pages } from './collections/Pages'
import { Posts } from './collections/Posts'
import { PlatformStaff } from './collections/PlatformStaff'
import { Clinics } from './collections/Clinics'
import { ClinicApplications } from './collections/ClinicApplications'
import { PatientClinicInquiries } from './collections/PatientClinicInquiries'
import { InquiryConversations } from './collections/InquiryConversations'
import { InquiryMessages } from './collections/InquiryMessages'
import { InquiryInternalNotes } from './collections/InquiryInternalNotes'
import { InquiryAttachments } from './collections/InquiryAttachments'
import { InquiryReadPositions } from './collections/InquiryReadPositions'
import { InquiryAuditEvents } from './collections/InquiryAuditEvents'
import { InquiryModerationCases } from './collections/InquiryModerationCases'
import { InquiryModerationEvents } from './collections/InquiryModerationEvents'
import { InquiryRetentionPolicies } from './collections/InquiryRetentionPolicies'
import { InquiryLegalHolds } from './collections/InquiryLegalHolds'
import { InquiryDeletionProofs } from './collections/InquiryDeletionProofs'
import { InquiryPreparations } from './collections/InquiryPreparations'
import {
  preparationGetHandler,
  preparationPostHandler,
  preparationSubmitHandler,
} from './endpoints/inquiryPreparations'
import { InquiryCommandLocks } from './collections/InquiryCommandLocks'
import { ClinicNotificationOccurrences } from './collections/ClinicNotificationOccurrences'
import { ClinicNotificationReadReceipts } from './collections/ClinicNotificationReadReceipts'
import { ClinicNotificationControls } from './collections/ClinicNotificationControls'
import { ReviewPublicationTransitions } from './collections/ReviewPublicationTransitions'
import { ReviewDecisionTransitions } from './collections/ReviewDecisionTransitions'
import { ReviewReports } from './collections/ReviewReports'
import { clinicDashboardReviewGetHandler } from './endpoints/clinicDashboardReviews'
import {
  clinicDashboardReviewsGetHandler,
  clinicDashboardReviewWorkloadGetHandler,
  clinicDashboardReviewRecordGetHandler,
  clinicDashboardReviewHistoryGetHandler,
  clinicDashboardReviewResponsesGetHandler,
  clinicDashboardReviewAppealsGetHandler,
  clinicDashboardReviewResponseVersionsGetHandler,
  clinicDashboardReviewAppealVersionsGetHandler,
  clinicDashboardReviewResponsesPostHandler,
  clinicDashboardReviewAppealsPostHandler,
  clinicDashboardReviewResponsePatchHandler,
} from './endpoints/clinicDashboardReviewOperations'
import { Doctors } from './collections/Doctors'
import { Accreditation } from './collections/Accreditation'
import { MedicalSpecialties } from './collections/MedicalSpecialties'
import { Treatments } from './collections/Treatments'
import { ClinicTreatments } from './collections/ClinicTreatments'
import { DoctorTreatments } from './collections/DoctorTreatments'
import { DoctorSpecialties } from './collections/DoctorSpecialties'
import { Reviews } from './collections/Reviews'
import { ReviewResponses } from './collections/ReviewResponses'
import { ReviewAppeals } from './collections/ReviewAppeals'
import { Countries } from './collections/Countries'
import { Cities } from './collections/Cities'
import { Tags } from './collections/Tags'
import { Patients } from './collections/Patients'
import { ClinicStaff } from './collections/ClinicStaff'
import { FavoriteClinics } from './collections/FavoriteClinics'
import { ClinicMedia } from './collections/ClinicMedia'
import { DoctorMedia } from './collections/DoctorMedia'
import { UserProfileMedia } from './collections/UserProfileMedia'
import { ClinicGalleryMedia } from './collections/ClinicGalleryMedia'
import { ClinicGalleryEntries } from './collections/ClinicGalleryEntries'
import { ClinicProfileDrafts } from './collections/ClinicProfileDrafts'

// Import Globals
import { Footer } from './globals/Footer/config'
import { CookieConsent } from './globals/CookieConsent/config'
import { Header } from './globals/Header/config'
import { UiCopyDelivery } from './globals/UiCopyDelivery/config'
import { AboutLanding, LandingPages, PartnerLanding } from './globals/LandingPages/config'
import { ensureManagedLegalContent } from './collections/Pages/legalPages'

// Import Plugins & Utilities
import { plugins } from './plugins'
import { defaultLexical } from '@/fields/defaultLexical'
import { getServerSideURL } from './utilities/getURL'
import { CONTENT_LOCALES } from '@/utilities/contentLocalization'
import { MEDIA_UPLOAD_MAX_BYTES, MEDIA_UPLOAD_TOO_LARGE_MESSAGE } from '@/config/mediaUploadPolicy'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const adminDashboardConfig = createAdminDashboardConfig(process.env)

// Load only when running tests
if (process.env.NODE_ENV === 'test') {
  dotenvConfig({ path: path.resolve(dirname, '../.env.test') })
}

const isDbPushEnabled = process.env.PAYLOAD_DB_PUSH === 'true' && process.env.NODE_ENV !== 'test'
const shouldUseSilentEmailAdapter = process.env.CI === 'true' || process.env.NODE_ENV === 'test'

const silentEmailAdapter: EmailAdapter<void> = () => ({
  defaultFromAddress: 'noreply@findmydoc.invalid',
  defaultFromName: 'findmydoc',
  name: 'silent-ci-email',
  sendEmail: async () => undefined,
})

export default buildConfig({
  // Keep production behavior unchanged while network-isolated tests run real Payload initialization.
  telemetry: process.env.VITEST !== 'true',
  // Keep the complete multipart request below Vercel's 4.5 MB request limit.
  upload: {
    limits: {
      fileSize: MEDIA_UPLOAD_MAX_BYTES,
    },
    abortOnLimit: true,
    responseOnLimit: MEDIA_UPLOAD_TOO_LARGE_MESSAGE,
    safeFileNames: true,
    preserveExtension: true,
  },
  endpoints: [
    ...uiCopyAuthorEditorEndpoints,
    ...uiCopyReleaseEndpoints,
    uiCopyPublishedState,
    ...uiCopyRetentionEndpoints,
    { path: '/ui-copy/store-review', method: 'post', handler: storeUiCopyReview },
    { path: '/ui-copy/initialize-preview', method: 'post', handler: initializeUiCopyPreview },
    { path: '/patient/inquiry-preparations', method: 'get', handler: preparationGetHandler },
    { path: '/patient/inquiry-preparations', method: 'post', handler: preparationPostHandler },
    { path: '/patient/inquiry-preparations/submit', method: 'post', handler: preparationSubmitHandler },
    ...clinicDashboardDoctorEndpoints,
    { path: '/internal/clinic-notifications/capture', method: 'get', handler: clinicNotificationCaptureGetHandler },
    { path: '/internal/clinic-notifications/capture', method: 'post', handler: clinicNotificationCapturePostHandler },
    {
      path: '/clinic-dashboard/clinics/:clinicId/reviews/workload',
      method: 'get',
      handler: clinicDashboardReviewWorkloadGetHandler,
    },
    { path: '/clinic-dashboard/clinics/:clinicId/reviews', method: 'get', handler: clinicDashboardReviewsGetHandler },
    {
      path: '/clinic-dashboard/clinics/:clinicId/reviews/:id/record',
      method: 'get',
      handler: clinicDashboardReviewRecordGetHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/reviews/:id/publication-history',
      method: 'get',
      handler: clinicDashboardReviewHistoryGetHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-responses/versions',
      method: 'get',
      handler: clinicDashboardReviewResponseVersionsGetHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-appeals/versions',
      method: 'get',
      handler: clinicDashboardReviewAppealVersionsGetHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-responses',
      method: 'get',
      handler: clinicDashboardReviewResponsesGetHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-appeals',
      method: 'get',
      handler: clinicDashboardReviewAppealsGetHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-responses',
      method: 'post',
      handler: clinicDashboardReviewResponsesPostHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-appeals',
      method: 'post',
      handler: clinicDashboardReviewAppealsPostHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/review-responses/:workflowId',
      method: 'patch',
      handler: clinicDashboardReviewResponsePatchHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/reviews/:id',
      method: 'get',
      handler: clinicDashboardReviewGetHandler,
    },
    {
      path: '/clinic-dashboard/bootstrap',
      method: 'get',
      handler: clinicDashboardBootstrapGetHandler as PayloadHandler,
    },
    { path: '/clinic-dashboard/notifications', method: 'get', handler: clinicDashboardNotificationsGetHandler },
    {
      path: '/clinic-dashboard/notifications/read',
      method: 'post',
      handler: clinicDashboardNotificationsReadPostHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/reporting',
      method: 'get',
      handler: clinicDashboardReportingGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/profile',
      method: 'get',
      handler: clinicDashboardProfileGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/profile/draft',
      method: 'post',
      handler: clinicDashboardProfileDraftPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/profile/draft',
      method: 'put',
      handler: clinicDashboardProfileDraftPutHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/profile/draft/discard',
      method: 'post',
      handler: clinicDashboardProfileDraftDiscardPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/profile/publish',
      method: 'post',
      handler: clinicDashboardProfilePublishPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/treatments',
      method: 'get',
      handler: clinicDashboardTreatmentsGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/treatments',
      method: 'post',
      handler: clinicDashboardTreatmentsPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/treatments',
      method: 'patch',
      handler: clinicDashboardTreatmentsPatchHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/gallery/media/:mediaId/image',
      method: 'get',
      handler: clinicDashboardGalleryImageGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/gallery',
      method: 'get',
      handler: clinicDashboardGalleryGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/gallery',
      method: 'put',
      handler: clinicDashboardGalleryPutHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/gallery/media',
      method: 'post',
      handler: clinicDashboardGalleryMediaPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/gallery/discard',
      method: 'post',
      handler: clinicDashboardGalleryDiscardPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/open-inventory',
      method: 'get',
      handler: clinicDashboardInquiryOpenInventoryGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries',
      method: 'get',
      handler: clinicDashboardInquiriesGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/detail',
      method: 'get',
      handler: clinicDashboardInquiryDetailGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/messages',
      method: 'post',
      handler: clinicDashboardInquiryMessagesPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/notes',
      method: 'post',
      handler: clinicDashboardInquiryNotesPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/state',
      method: 'patch',
      handler: clinicDashboardInquiryStatePatchHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/read-position',
      method: 'put',
      handler: clinicDashboardInquiryReadPositionPutHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/contact/reveal',
      method: 'post',
      handler: clinicDashboardInquiryContactRevealPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/attachments/drafts',
      method: 'post',
      handler: clinicDashboardInquiryAttachmentDraftPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/attachments/drafts/finalize',
      method: 'post',
      handler: clinicDashboardInquiryAttachmentFinalizePostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/attachments/drafts/discard',
      method: 'post',
      handler: clinicDashboardInquiryAttachmentDiscardPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/attachments/preview',
      method: 'get',
      handler: clinicDashboardInquiryAttachmentPreviewGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/attachments/download',
      method: 'get',
      handler: clinicDashboardInquiryAttachmentDownloadGetHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/report',
      method: 'post',
      handler: clinicInquiryReportPostHandler as PayloadHandler,
    },
    {
      path: '/clinic-dashboard/clinics/:clinicId/inquiries/appeal',
      method: 'post',
      handler: clinicInquiryAppealPostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries',
      method: 'get',
      handler: patientInquiriesGetHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries',
      method: 'post',
      handler: patientInquiryCreatePostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/detail',
      method: 'get',
      handler: patientInquiryDetailGetHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/messages',
      method: 'post',
      handler: patientInquiryMessagesPostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/read-position',
      method: 'put',
      handler: patientInquiryReadPositionPutHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/attachments/drafts',
      method: 'post',
      handler: patientInquiryAttachmentDraftPostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/attachments/drafts/finalize',
      method: 'post',
      handler: patientInquiryAttachmentFinalizePostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/attachments/drafts/discard',
      method: 'post',
      handler: patientInquiryAttachmentDiscardPostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/attachments/download',
      method: 'get',
      handler: patientInquiryAttachmentDownloadGetHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/report',
      method: 'post',
      handler: patientInquiryReportPostHandler as PayloadHandler,
    },
    {
      path: '/patient/inquiries/appeal',
      method: 'post',
      handler: patientInquiryAppealPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-moderation/cases/read',
      method: 'post',
      handler: platformInquiryModerationCaseReadPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-moderation/cases/expand-access',
      method: 'post',
      handler: platformInquiryModerationAccessExpandPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-moderation/cases/decision',
      method: 'post',
      handler: platformInquiryModerationDecisionPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-moderation/cases/appeal-decision',
      method: 'post',
      handler: platformInquiryModerationAppealDecisionPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/review-queue',
      method: 'post',
      handler: platformInquiryRetentionReviewQueuePostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/cutover',
      method: 'post',
      handler: platformInquiryRetentionCutoverPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/content/hard-delete',
      method: 'post',
      handler: platformInquiryRetentionContentHardDeletePostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/anonymize',
      method: 'post',
      handler: platformInquiryRetentionAnonymizePostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/hard-delete',
      method: 'post',
      handler: platformInquiryRetentionPackageHardDeletePostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/pending-deletes/recover',
      method: 'post',
      handler: platformInquiryRetentionPendingDeletesRecoverPostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/legal-holds/place',
      method: 'post',
      handler: platformInquiryLegalHoldPlacePostHandler as PayloadHandler,
    },
    {
      path: '/platform/inquiry-retention/legal-holds/release',
      method: 'post',
      handler: platformInquiryLegalHoldReleasePostHandler as PayloadHandler,
    },
    { path: '/seed', method: 'post', handler: seedPostHandler as PayloadHandler },
    { path: '/seed', method: 'get', handler: seedGetHandler as PayloadHandler },
    { path: '/seed/retry', method: 'post', handler: seedRetryHandler as PayloadHandler },
    { path: '/seed/advance', method: 'get', handler: seedAdvanceHandler as PayloadHandler },
    {
      path: '/cache-revalidation/visibility',
      method: 'get',
      handler: cacheRevalidationVisibilityGetHandler as PayloadHandler,
    },
  ],
  admin: {
    dashboard: {
      widgets: adminDashboardConfig.widgets as never,
      defaultLayout: adminDashboardConfig.defaultLayout as never,
    },
    meta: {
      icons: [
        {
          rel: 'icon',
          type: 'image/svg+xml',
          url: '/favicon.svg?v=20260319',
        },
      ],
    },
    components: {
      graphics: {
        Icon: '@/components/organisms/AdminBranding/AdminNavIcon',
        Logo: '@/components/organisms/AdminBranding/AdminLoginLogo',
      },
      providers: ['@/components/organisms/AdminBranding/AdminThemeProvider'],
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
    routes: {
      login: '/login',
      // Keep Payload's empty-user redirect on the normal login route; public bootstrap paths are blocked separately.
      createFirstUser: '/login',
      logout: '/logout',
    },
    avatar: {
      Component: '@/components/organisms/AdminBranding/AdminAccountAvatar',
    },
    theme: 'light',
    user: PlatformStaff.slug,
    livePreview: {
      breakpoints: [
        {
          label: 'Mobile',
          name: 'mobile',
          width: 375,
          height: 667,
        },
        {
          label: 'Tablet',
          name: 'tablet',
          width: 768,
          height: 1024,
        },
        {
          label: 'Desktop',
          name: 'desktop',
          width: 1440,
          height: 900,
        },
      ],
    },
  },
  // This config helps us configure global or default features that the other editors can inherit
  editor: defaultLexical,
  db: postgresAdapter({
    afterSchemaInit: [transactionalEmailEventSchema],
    // Keep schema push disabled by default so all shared schema changes flow through migrations.
    // Opt in only for throwaway local experiments with PAYLOAD_DB_PUSH=true.
    push: isDbPushEnabled,
    pool: createPayloadRuntimePoolConfig(),
  }),
  hooks: {
    afterError: [payloadDatabaseAvailabilityAfterError],
  },
  collections: [
    TransactionalEmailOutbox,
    TransactionalEmailEvents,
    Pages,
    Posts,
    ClinicMedia,
    ClinicGalleryMedia,
    ClinicGalleryEntries,
    DoctorMedia,
    UserProfileMedia,
    Categories,
    Patients,
    ClinicStaff,
    ClinicGroups,
    ClinicProfileDrafts,
    PlatformStaff,
    ClinicApplications,
    PatientClinicInquiries,
    InquiryConversations,
    InquiryMessages,
    InquiryInternalNotes,
    InquiryAttachments,
    InquiryReadPositions,
    InquiryAuditEvents,
    InquiryModerationCases,
    InquiryModerationEvents,
    InquiryRetentionPolicies,
    InquiryLegalHolds,
    InquiryDeletionProofs,
    InquiryCommandLocks,
    InquiryPreparations,
    ClinicNotificationOccurrences,
    ClinicNotificationReadReceipts,
    ClinicNotificationControls,
    ReviewPublicationTransitions,
    ReviewDecisionTransitions,
    ReviewReports,
    Clinics,
    Doctors,
    Accreditation,
    MedicalSpecialties,
    Treatments,
    ClinicTreatments,
    DoctorTreatments,
    DoctorSpecialties,
    FavoriteClinics,
    Reviews,
    ReviewResponses,
    ReviewAppeals,
    Countries,
    Cities,
    Tags,
    // Payload renders collections before globals within each navigation group.
    PlatformContentMedia,
    AuthActions,
    RecoveryRequestEvents,
  ],
  cors: [getServerSideURL()].filter(Boolean),
  email: shouldUseSilentEmailAdapter ? silentEmailAdapter : undefined,
  globals: [Header, Footer, CookieConsent, LandingPages, AboutLanding, PartnerLanding, UiCopyDelivery],
  experimental: { localizeStatus: true },
  i18n: { fallbackLanguage: 'en', supportedLanguages: { en, de } },
  localization: {
    locales: [
      {
        code: CONTENT_LOCALES[0],
        label: 'English',
      },
      {
        code: CONTENT_LOCALES[1],
        label: 'German',
      },
    ],
    defaultLocale: 'de',
    defaultLocalePublishOption: 'active',
    fallback: true,
  },
  plugins: [...plugins],
  secret: process.env.PAYLOAD_SECRET,
  sharp,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  jobs: {
    access: {
      run: canRunPayloadJobs,
    },
    enableConcurrencyControl: true,
    tasks: [seedChunkTask],
  },
  logger: createPayloadLoggerConfig(process.env),
  onInit: async (payload) => {
    protectAuthActionProtocolStorage(payload)
    installClinicGalleryUploadReplay(payload)
    if (process.env.NEXT_PHASE === 'phase-production-build') {
      return
    }

    validateTransactionalEmailStartup()
    installPostSchedulingLogs(payload)
    if (process.env.CI === 'true') return

    await ensureManagedLegalContent(payload)
  },
})
