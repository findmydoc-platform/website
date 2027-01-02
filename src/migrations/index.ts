import * as migration_20260112_225205 from './20260112_225205'
import * as migration_20260120_202321_payload_mcp from './20260120_202321_payload_mcp'
import * as migration_20260121_075315_add_imports_collection from './20260121_075315_add_imports_collection'
import * as migration_20260123_101500_user_profile_media_drop_alt_caption from './20260123_101500_user_profile_media_drop_alt_caption'
import * as migration_20260126_144212_import_plugin from './20260126_144212_import_plugin'
import * as migration_20260206_103034_compliance_blog_schema from './20260206_103034_compliance_blog_schema'
import * as migration_20260206_201356_autho_basic_change from './20260206_201356_autho_basic_change'
import * as migration_20260206_201500_header_nav_sub_items from './20260206_201500_header_nav_sub_items'
import * as migration_20260210_141228_add_clinic_verification_tier from './20260210_141228_add_clinic_verification_tier'
import * as migration_20260212_224719_add_clinic_media_stable_id from './20260212_224719_add_clinic_media_stable_id'
import * as migration_20260214_105223_header_footer_nav_groups from './20260214_105223_header_footer_nav_groups'
import * as migration_20260216_085324_rename_medical_specialties_feature_image from './20260216_085324_rename_medical_specialties_feature_image'
import * as migration_20260223_212423_nested_docs_medical_specialties from './20260223_212423_nested_docs_medical_specialties'
import * as migration_20260301_220101_add_doctors_gender_field from './20260301_220101_add_doctors_gender_field'
import * as migration_20260302_102254_ci_schema_alignment from './20260302_102254_ci_schema_alignment'
import * as migration_20260302_214556_clinic_nullable_and_import_slug_enum from './20260302_214556_clinic_nullable_and_import_slug_enum'
import * as migration_20260317_101350_add_forms_slug from './20260317_101350_add_forms_slug'
import * as migration_20260319_063449_enable_jobs_concurrency_control from './20260319_063449_enable_jobs_concurrency_control'
import * as migration_20260331_200049_add_cookie_consent_global from './20260331_200049_add_cookie_consent_global'
import * as migration_20260331_212823_add_cookie_consent_privacy_page_relation from './20260331_212823_add_cookie_consent_privacy_page_relation'
import * as migration_20260331_230706_add_cookie_consent_optional_categories from './20260331_230706_add_cookie_consent_optional_categories'
import * as migration_20260402_192515_hardcode_cookie_consent_optional_categories from './20260402_192515_hardcode_cookie_consent_optional_categories'
import * as migration_20260421_170121_posts_populated_authors_virtual_field_pilot from './20260421_170121_posts_populated_authors_virtual_field_pilot'
import * as migration_20260428_214544_pages_posts_localization_pilot from './20260428_214544_pages_posts_localization_pilot'
import * as migration_20260501_124222_add_landing_pages_global from './20260501_124222_add_landing_pages_global'
import * as migration_20260515_183343_optional_clinic_contact_fields from './20260515_183343_optional_clinic_contact_fields'
import * as migration_20260521_094921_rename_public_contact_form_slug from './20260521_094921_rename_public_contact_form_slug'
import * as migration_20260522_092743_add_patient_clinic_inquiries from './20260522_092743_add_patient_clinic_inquiries'
import * as migration_20260526_125953_add_clinic_application_public_profile from './20260526_125953_add_clinic_application_public_profile'
import * as migration_20260531_174302_clinic_registration_application_funnel_fields from './20260531_174302_clinic_registration_application_funnel_fields'
import * as migration_20260602_140709_medical_specialty_icon_key from './20260602_140709_medical_specialty_icon_key'
import * as migration_20260604_204616_add_clinic_internal_primary_contact from './20260604_204616_add_clinic_internal_primary_contact'
import * as migration_20260607_130328_review_authorship_patients from './20260607_130328_review_authorship_patients'
import * as migration_20260608_103813_review_patient_nullable_after_delete from './20260608_103813_review_patient_nullable_after_delete'
import * as migration_20260608_201246_add_review_uniqueness_index from './20260608_201246_add_review_uniqueness_index'
import * as migration_20260608_202044_add_clinic_gallery_entry_defaults from './20260608_202044_add_clinic_gallery_entry_defaults'
import * as migration_20260611_073829_add_about_landing_page_content from './20260611_073829_add_about_landing_page_content'
import * as migration_20260613_193533_landing_pages_intro_sections from './20260613_193533_landing_pages_intro_sections'
import * as migration_20260615_071325_clinic_partner_registration_intro from './20260615_071325_clinic_partner_registration_intro'
import * as migration_20260620_143121_clinic_partner_team_cta from './20260620_143121_clinic_partner_team_cta'
import * as migration_20260622_191754_add_doctor_media_stable_id from './20260622_191754_add_doctor_media_stable_id'
import * as migration_20260714_142106_direct_staff_auth_expand from './20260714_142106_direct_staff_auth_expand'
import * as migration_20260714_172812_direct_staff_auth_switch from './20260714_172812_direct_staff_auth_switch'
import * as migration_20260715_070513_direct_staff_auth_follow_up from './20260715_070513_direct_staff_auth_follow_up'
import * as migration_20260715_142254_direct_staff_auth_contract from './20260715_142254_direct_staff_auth_contract'
import * as migration_20260715_200710_landing_subscription_pricing_compatibility from './20260715_200710_landing_subscription_pricing_compatibility'
import * as migration_20260719_195546_direct_staff_auth_snapshot_alignment from './20260719_195546_direct_staff_auth_snapshot_alignment'
import * as migration_20260720_095925_clinic_onboarding_lifecycle from './20260720_095925_clinic_onboarding_lifecycle'
import * as migration_20260720_130148_clinic_onboarding_observability from './20260720_130148_clinic_onboarding_observability'
import * as migration_20260721_121344_disable_clinic_gallery_mcp from './20260721_121344_disable_clinic_gallery_mcp'
import * as migration_20260721_133332_doctor_availability_and_geo_point_order from './20260721_133332_doctor_availability_and_geo_point_order'
import * as migration_20260722_144920_clinic_gallery_mcp_snapshot_alignment from './20260722_144920_clinic_gallery_mcp_snapshot_alignment'
import * as migration_20260727_145822_doctor_biography_plain_text from './20260727_145822_doctor_biography_plain_text'
import * as migration_20260728_225058_clinic_opening_hours_active_treatments from './20260728_225058_clinic_opening_hours_active_treatments'
import * as migration_20260729_235647_review_responses_and_appeals from './20260729_235647_review_responses_and_appeals'
import * as migration_20260730_121845_clinic_postal_code_price_contract from './20260730_121845_clinic_postal_code_price_contract'
import * as migration_20260730_201810_clinics_turkiye_country_relationship from './20260730_201810_clinics_turkiye_country_relationship'
import * as migration_20260730_205420_clinic_profile_drafts from './20260730_205420_clinic_profile_drafts'
import * as migration_20260730_213353_recalculate_normalized_treatment_prices from './20260730_213353_recalculate_normalized_treatment_prices'
import * as migration_20260808_125901_review_schema_snapshot_alignment from './20260808_125901_review_schema_snapshot_alignment'
import * as migration_20260808_130742_review_versioned_moderation_foundation from './20260808_130742_review_versioned_moderation_foundation'
import * as migration_20260814_102337_clinic_profile_gallery from './20260814_102337_clinic_profile_gallery'
import * as migration_20260824_135226_inquiry_communication_foundation from './20260824_135226_inquiry_communication_foundation'
import * as migration_20260824_191853_inquiry_moderation_foundation from './20260824_191853_inquiry_moderation_foundation'
import * as migration_20260824_193039_inquiry_moderation_audit_events from './20260824_193039_inquiry_moderation_audit_events'
import * as migration_20260824_201842_inquiry_moderation_measure_end from './20260824_201842_inquiry_moderation_measure_end'
import * as migration_20260824_205617_inquiry_retention_deletion_foundation from './20260824_205617_inquiry_retention_deletion_foundation'
import * as migration_20260824_205919_inquiry_retention_content_state from './20260824_205919_inquiry_retention_content_state'
import * as migration_20260824_230756_inquiry_retention_active_hold_key from './20260824_230756_inquiry_retention_active_hold_key'
import * as migration_20260824_233016_inquiry_retention_policy_effective_date from './20260824_233016_inquiry_retention_policy_effective_date'
import * as migration_20260824_235512_inquiry_retention_delete_intent_operation from './20260824_235512_inquiry_retention_delete_intent_operation'
import * as migration_20260825_015705_inquiry_command_locks from './20260825_015705_inquiry_command_locks'
import * as migration_20260825_054030_inquiry_identity_package_deletion from './20260825_054030_inquiry_identity_package_deletion'
import * as migration_20260905_135339_landing_subscription_pricing_contract from './20260905_135339_landing_subscription_pricing_contract'
import * as migration_20260907_091852_remove_search_compatibility from './20260907_091852_remove_search_compatibility'
import * as migration_20260907_092854_remove_search_contract from './20260907_092854_remove_search_contract'
import * as migration_20260915_214645_transactional_email_acceptance from './20260915_214645_transactional_email_acceptance'
import * as migration_20260916_001253_transactional_email_worker from './20260916_001253_transactional_email_worker'
import * as migration_20260916_021357_transactional_email_retry from './20260916_021357_transactional_email_retry'
import * as migration_20260916_050558_transactional_email_event_invariants from './20260916_050558_transactional_email_event_invariants'
import * as migration_20260927_051347_transactional_email_activation_outcomes from './20260927_051347_transactional_email_activation_outcomes'
import * as migration_20260927_063204_transactional_email_provider_preparation from './20260927_063204_transactional_email_provider_preparation'
import * as migration_20260927_070749_transactional_email_delivery_outcomes from './20260927_070749_transactional_email_delivery_outcomes'
import * as migration_20260927_073954_transactional_email_provider_results from './20260927_073954_transactional_email_provider_results'
import * as migration_20260927_074230_transactional_email_provider_mapping from './20260927_074230_transactional_email_provider_mapping'
import * as migration_20260927_091630_transactional_email_suppressions from './20260927_091630_transactional_email_suppressions'
import * as migration_20260929_191230_mcp_posts_mcp_access from './20260929_191230_mcp_posts_mcp_access'
import * as migration_20260930_224722_transactional_email_preparation_outcomes from './20260930_224722_transactional_email_preparation_outcomes'
import * as migration_20261001_123848_auth_actions_lifecycle from './20261001_123848_auth_actions_lifecycle'
import * as migration_20261001_132351_auth_actions_principal_binding from './20261001_132351_auth_actions_principal_binding'
import * as migration_20261002_112214_auth_action_product_bindings from './20261002_112214_auth_action_product_bindings'
import * as migration_20261002_115916_patient_verification_correlation from './20261002_115916_patient_verification_correlation'
import * as migration_20261002_150524_recovery_request_limits from './20261002_150524_recovery_request_limits'
import * as migration_20261003_075837_clinic_participation_completion from './20261003_075837_clinic_participation_completion'
import * as migration_20261003_104659_clinic_invitation_authorization from './20261003_104659_clinic_invitation_authorization'
import * as migration_20261011_072913_payload_390_storage_object_key from './20261011_072913_payload_390_storage_object_key'
import * as migration_20261013_225346_clinic_notification_foundation from './20261013_225346_clinic_notification_foundation'
import * as migration_20261013_232344_clinic_notification_retention_control from './20261013_232344_clinic_notification_retention_control'
import * as migration_20261013_234505_clinic_notification_scope from './20261013_234505_clinic_notification_scope'
import * as migration_20261014_064510_review_notification_transitions from './20261014_064510_review_notification_transitions'
import * as migration_20261014_083610_review_decision_transitions from './20261014_083610_review_decision_transitions'
import * as migration_20261017_084048_clinic_staff_identity_activation from './20261017_084048_clinic_staff_identity_activation'
import * as migration_20261017_085356_clinic_groups_initial_membership from './20261017_085356_clinic_groups_initial_membership'
import * as migration_20261017_091316_clinic_staff_group_assignment from './20261017_091316_clinic_staff_group_assignment'
import * as migration_20261017_101649_personal_group_invitation from './20261017_101649_personal_group_invitation'
import * as migration_20261107_091935_inquiry_preparations from './20261107_091935_inquiry_preparations'
import * as migration_20261107_123538_settle_inquiry_attempts from './20261107_123538_settle_inquiry_attempts'
import * as migration_20261108_230722_clinic_profile_mcp_permissions from './20261108_230722_clinic_profile_mcp_permissions'
import * as migration_20261109_005746_clinic_group_mcp_read from './20261109_005746_clinic_group_mcp_read'
import * as migration_20261109_100853_read_doctor_image_mcp from './20261109_100853_read_doctor_image_mcp'
import * as migration_20261111_092853_align_localized_parent_indexes from './20261111_092853_align_localized_parent_indexes'
import * as migration_20261111_145406_cookie_consent_approved_prompt from './20261111_145406_cookie_consent_approved_prompt'
import * as migration_20261122_215857_localize_page_publication from './20261122_215857_localize_page_publication'
import * as migration_20261122_221913_localize_post_publication from './20261122_221913_localize_post_publication'
import * as migration_20261123_095220_add_redirect_http_status from './20261123_095220_add_redirect_http_status'
import * as migration_20261125_151218_repair_empty_german_post_publication from './20261125_151218_repair_empty_german_post_publication'
import * as migration_20261126_134943_localize_category_titles from './20261126_134943_localize_category_titles'
import * as migration_20261127_130352_stage_mcp_clinic_onboarding from './20261127_130352_stage_mcp_clinic_onboarding'
import * as migration_20261127_132120_blog_editorial_upload from './20261127_132120_blog_editorial_upload'
import * as migration_20261127_132530_clinic_onboarding_decision_grant from './20261127_132530_clinic_onboarding_decision_grant'
import * as migration_20261128_143007_patient_auth_action_locale from './20261128_143007_patient_auth_action_locale'
import * as migration_20261128_145222_localized_comparison_labels from './20261128_145222_localized_comparison_labels'
import * as migration_20261128_154949_localized_clinic_profile_overview from './20261128_154949_localized_clinic_profile_overview'
import * as migration_20261128_160635_localized_full_home_content from './20261128_160635_localized_full_home_content'
import * as migration_20261128_161951_localized_clinic_team_profiles from './20261128_161951_localized_clinic_team_profiles'
import * as migration_20261128_162629_localized_editorial_landing_pages from './20261128_162629_localized_editorial_landing_pages'
import * as migration_20261128_172242_inquiry_journey_locale from './20261128_172242_inquiry_journey_locale'
import * as migration_20261128_205318_independent_editorial_landing_publication from './20261128_205318_independent_editorial_landing_publication'
import * as migration_20261130_144935_create_review_reports from './20261130_144935_create_review_reports'
import * as migration_20261202_110855_align_payload_identifier_names from './20261202_110855_align_payload_identifier_names'
import * as migration_20261208_130444_drop_transactional_email_suppressions from './20261208_130444_drop_transactional_email_suppressions'
import * as migration_20261208_213236_store_latest_lettermint_event from './20261208_213236_store_latest_lettermint_event'
import * as migration_20261209_101604_store_lettermint_replay_receipts from './20261209_101604_store_lettermint_replay_receipts'
import * as migration_20261210_083429_remove_legacy_lettermint_event_fields from './20261210_083429_remove_legacy_lettermint_event_fields'
import * as migration_20261211_103549_add_ui_copy_delivery from './20261211_103549_add_ui_copy_delivery'
import * as migration_20261217_103449_editorial_ai_image_disclosure from './20261217_103449_editorial_ai_image_disclosure'
import * as migration_20261217_164452_mcp_task_grants from './20261217_164452_mcp_task_grants'
import * as migration_20261221_074424_clinic_visit_facilities from './20261221_074424_clinic_visit_facilities'
import * as migration_20261221_080348_clinic_offer_details from './20261221_080348_clinic_offer_details'
import * as migration_20261221_082750_clinic_arrival_and_support from './20261221_082750_clinic_arrival_and_support'
import * as migration_20261221_091707_doctor_inactive_default from './20261221_091707_doctor_inactive_default'
import * as migration_20261230_141219_bilingual_public_labels from './20261230_141219_bilingual_public_labels'

export const migrations = [
  {
    up: migration_20260112_225205.up,
    down: migration_20260112_225205.down,
    name: '20260112_225205',
  },
  {
    up: migration_20260120_202321_payload_mcp.up,
    down: migration_20260120_202321_payload_mcp.down,
    name: '20260120_202321_payload_mcp',
  },
  {
    up: migration_20260121_075315_add_imports_collection.up,
    down: migration_20260121_075315_add_imports_collection.down,
    name: '20260121_075315_add_imports_collection',
  },
  {
    up: migration_20260123_101500_user_profile_media_drop_alt_caption.up,
    down: migration_20260123_101500_user_profile_media_drop_alt_caption.down,
    name: '20260123_101500_user_profile_media_drop_alt_caption',
  },
  {
    up: migration_20260126_144212_import_plugin.up,
    down: migration_20260126_144212_import_plugin.down,
    name: '20260126_144212_import_plugin',
  },
  {
    up: migration_20260206_103034_compliance_blog_schema.up,
    down: migration_20260206_103034_compliance_blog_schema.down,
    name: '20260206_103034_compliance_blog_schema',
  },
  {
    up: migration_20260206_201356_autho_basic_change.up,
    down: migration_20260206_201356_autho_basic_change.down,
    name: '20260206_201356_autho_basic_change',
  },
  {
    up: migration_20260206_201500_header_nav_sub_items.up,
    down: migration_20260206_201500_header_nav_sub_items.down,
    name: '20260206_201500_header_nav_sub_items',
  },
  {
    up: migration_20260210_141228_add_clinic_verification_tier.up,
    down: migration_20260210_141228_add_clinic_verification_tier.down,
    name: '20260210_141228_add_clinic_verification_tier',
  },
  {
    up: migration_20260212_224719_add_clinic_media_stable_id.up,
    down: migration_20260212_224719_add_clinic_media_stable_id.down,
    name: '20260212_224719_add_clinic_media_stable_id',
  },
  {
    up: migration_20260214_105223_header_footer_nav_groups.up,
    down: migration_20260214_105223_header_footer_nav_groups.down,
    name: '20260214_105223_header_footer_nav_groups',
  },
  {
    up: migration_20260216_085324_rename_medical_specialties_feature_image.up,
    down: migration_20260216_085324_rename_medical_specialties_feature_image.down,
    name: '20260216_085324_rename_medical_specialties_feature_image',
  },
  {
    up: migration_20260223_212423_nested_docs_medical_specialties.up,
    down: migration_20260223_212423_nested_docs_medical_specialties.down,
    name: '20260223_212423_nested_docs_medical_specialties',
  },
  {
    up: migration_20260301_220101_add_doctors_gender_field.up,
    down: migration_20260301_220101_add_doctors_gender_field.down,
    name: '20260301_220101_add_doctors_gender_field',
  },
  {
    up: migration_20260302_102254_ci_schema_alignment.up,
    down: migration_20260302_102254_ci_schema_alignment.down,
    name: '20260302_102254_ci_schema_alignment',
  },
  {
    up: migration_20260302_214556_clinic_nullable_and_import_slug_enum.up,
    down: migration_20260302_214556_clinic_nullable_and_import_slug_enum.down,
    name: '20260302_214556_clinic_nullable_and_import_slug_enum',
  },
  {
    up: migration_20260317_101350_add_forms_slug.up,
    down: migration_20260317_101350_add_forms_slug.down,
    name: '20260317_101350_add_forms_slug',
  },
  {
    up: migration_20260319_063449_enable_jobs_concurrency_control.up,
    down: migration_20260319_063449_enable_jobs_concurrency_control.down,
    name: '20260319_063449_enable_jobs_concurrency_control',
  },
  {
    up: migration_20260331_200049_add_cookie_consent_global.up,
    down: migration_20260331_200049_add_cookie_consent_global.down,
    name: '20260331_200049_add_cookie_consent_global',
  },
  {
    up: migration_20260331_212823_add_cookie_consent_privacy_page_relation.up,
    down: migration_20260331_212823_add_cookie_consent_privacy_page_relation.down,
    name: '20260331_212823_add_cookie_consent_privacy_page_relation',
  },
  {
    up: migration_20260331_230706_add_cookie_consent_optional_categories.up,
    down: migration_20260331_230706_add_cookie_consent_optional_categories.down,
    name: '20260331_230706_add_cookie_consent_optional_categories',
  },
  {
    up: migration_20260402_192515_hardcode_cookie_consent_optional_categories.up,
    down: migration_20260402_192515_hardcode_cookie_consent_optional_categories.down,
    name: '20260402_192515_hardcode_cookie_consent_optional_categories',
  },
  {
    up: migration_20260421_170121_posts_populated_authors_virtual_field_pilot.up,
    down: migration_20260421_170121_posts_populated_authors_virtual_field_pilot.down,
    name: '20260421_170121_posts_populated_authors_virtual_field_pilot',
  },
  {
    up: migration_20260428_214544_pages_posts_localization_pilot.up,
    down: migration_20260428_214544_pages_posts_localization_pilot.down,
    name: '20260428_214544_pages_posts_localization_pilot',
  },
  {
    up: migration_20260501_124222_add_landing_pages_global.up,
    down: migration_20260501_124222_add_landing_pages_global.down,
    name: '20260501_124222_add_landing_pages_global',
  },
  {
    up: migration_20260515_183343_optional_clinic_contact_fields.up,
    down: migration_20260515_183343_optional_clinic_contact_fields.down,
    name: '20260515_183343_optional_clinic_contact_fields',
  },
  {
    up: migration_20260521_094921_rename_public_contact_form_slug.up,
    down: migration_20260521_094921_rename_public_contact_form_slug.down,
    name: '20260521_094921_rename_public_contact_form_slug',
  },
  {
    up: migration_20260522_092743_add_patient_clinic_inquiries.up,
    down: migration_20260522_092743_add_patient_clinic_inquiries.down,
    name: '20260522_092743_add_patient_clinic_inquiries',
  },
  {
    up: migration_20260526_125953_add_clinic_application_public_profile.up,
    down: migration_20260526_125953_add_clinic_application_public_profile.down,
    name: '20260526_125953_add_clinic_application_public_profile',
  },
  {
    up: migration_20260531_174302_clinic_registration_application_funnel_fields.up,
    down: migration_20260531_174302_clinic_registration_application_funnel_fields.down,
    name: '20260531_174302_clinic_registration_application_funnel_fields',
  },
  {
    up: migration_20260602_140709_medical_specialty_icon_key.up,
    down: migration_20260602_140709_medical_specialty_icon_key.down,
    name: '20260602_140709_medical_specialty_icon_key',
  },
  {
    up: migration_20260604_204616_add_clinic_internal_primary_contact.up,
    down: migration_20260604_204616_add_clinic_internal_primary_contact.down,
    name: '20260604_204616_add_clinic_internal_primary_contact',
  },
  {
    up: migration_20260607_130328_review_authorship_patients.up,
    down: migration_20260607_130328_review_authorship_patients.down,
    name: '20260607_130328_review_authorship_patients',
  },
  {
    up: migration_20260608_103813_review_patient_nullable_after_delete.up,
    down: migration_20260608_103813_review_patient_nullable_after_delete.down,
    name: '20260608_103813_review_patient_nullable_after_delete',
  },
  {
    up: migration_20260608_201246_add_review_uniqueness_index.up,
    down: migration_20260608_201246_add_review_uniqueness_index.down,
    name: '20260608_201246_add_review_uniqueness_index',
  },
  {
    up: migration_20260608_202044_add_clinic_gallery_entry_defaults.up,
    down: migration_20260608_202044_add_clinic_gallery_entry_defaults.down,
    name: '20260608_202044_add_clinic_gallery_entry_defaults',
  },
  {
    up: migration_20260611_073829_add_about_landing_page_content.up,
    down: migration_20260611_073829_add_about_landing_page_content.down,
    name: '20260611_073829_add_about_landing_page_content',
  },
  {
    up: migration_20260613_193533_landing_pages_intro_sections.up,
    down: migration_20260613_193533_landing_pages_intro_sections.down,
    name: '20260613_193533_landing_pages_intro_sections',
  },
  {
    up: migration_20260615_071325_clinic_partner_registration_intro.up,
    down: migration_20260615_071325_clinic_partner_registration_intro.down,
    name: '20260615_071325_clinic_partner_registration_intro',
  },
  {
    up: migration_20260620_143121_clinic_partner_team_cta.up,
    down: migration_20260620_143121_clinic_partner_team_cta.down,
    name: '20260620_143121_clinic_partner_team_cta',
  },
  {
    up: migration_20260622_191754_add_doctor_media_stable_id.up,
    down: migration_20260622_191754_add_doctor_media_stable_id.down,
    name: '20260622_191754_add_doctor_media_stable_id',
  },
  {
    up: migration_20260714_142106_direct_staff_auth_expand.up,
    down: migration_20260714_142106_direct_staff_auth_expand.down,
    name: '20260714_142106_direct_staff_auth_expand',
  },
  {
    up: migration_20260714_172812_direct_staff_auth_switch.up,
    down: migration_20260714_172812_direct_staff_auth_switch.down,
    name: '20260714_172812_direct_staff_auth_switch',
  },
  {
    up: migration_20260715_070513_direct_staff_auth_follow_up.up,
    down: migration_20260715_070513_direct_staff_auth_follow_up.down,
    name: '20260715_070513_direct_staff_auth_follow_up',
  },
  {
    up: migration_20260715_142254_direct_staff_auth_contract.up,
    down: migration_20260715_142254_direct_staff_auth_contract.down,
    name: '20260715_142254_direct_staff_auth_contract',
  },
  {
    up: migration_20260715_200710_landing_subscription_pricing_compatibility.up,
    down: migration_20260715_200710_landing_subscription_pricing_compatibility.down,
    name: '20260715_200710_landing_subscription_pricing_compatibility',
  },
  {
    up: migration_20260719_195546_direct_staff_auth_snapshot_alignment.up,
    down: migration_20260719_195546_direct_staff_auth_snapshot_alignment.down,
    name: '20260719_195546_direct_staff_auth_snapshot_alignment',
  },
  {
    up: migration_20260720_095925_clinic_onboarding_lifecycle.up,
    down: migration_20260720_095925_clinic_onboarding_lifecycle.down,
    name: '20260720_095925_clinic_onboarding_lifecycle',
  },
  {
    up: migration_20260720_130148_clinic_onboarding_observability.up,
    down: migration_20260720_130148_clinic_onboarding_observability.down,
    name: '20260720_130148_clinic_onboarding_observability',
  },
  {
    up: migration_20260721_121344_disable_clinic_gallery_mcp.up,
    down: migration_20260721_121344_disable_clinic_gallery_mcp.down,
    name: '20260721_121344_disable_clinic_gallery_mcp',
  },
  {
    up: migration_20260721_133332_doctor_availability_and_geo_point_order.up,
    down: migration_20260721_133332_doctor_availability_and_geo_point_order.down,
    name: '20260721_133332_doctor_availability_and_geo_point_order',
  },
  {
    up: migration_20260722_144920_clinic_gallery_mcp_snapshot_alignment.up,
    down: migration_20260722_144920_clinic_gallery_mcp_snapshot_alignment.down,
    name: '20260722_144920_clinic_gallery_mcp_snapshot_alignment',
  },
  {
    up: migration_20260727_145822_doctor_biography_plain_text.up,
    down: migration_20260727_145822_doctor_biography_plain_text.down,
    name: '20260727_145822_doctor_biography_plain_text',
  },
  {
    up: migration_20260728_225058_clinic_opening_hours_active_treatments.up,
    down: migration_20260728_225058_clinic_opening_hours_active_treatments.down,
    name: '20260728_225058_clinic_opening_hours_active_treatments',
  },
  {
    up: migration_20260729_235647_review_responses_and_appeals.up,
    down: migration_20260729_235647_review_responses_and_appeals.down,
    name: '20260729_235647_review_responses_and_appeals',
  },
  {
    up: migration_20260730_121845_clinic_postal_code_price_contract.up,
    down: migration_20260730_121845_clinic_postal_code_price_contract.down,
    name: '20260730_121845_clinic_postal_code_price_contract',
  },
  {
    up: migration_20260730_201810_clinics_turkiye_country_relationship.up,
    down: migration_20260730_201810_clinics_turkiye_country_relationship.down,
    name: '20260730_201810_clinics_turkiye_country_relationship',
  },
  {
    up: migration_20260730_205420_clinic_profile_drafts.up,
    down: migration_20260730_205420_clinic_profile_drafts.down,
    name: '20260730_205420_clinic_profile_drafts',
  },
  {
    up: migration_20260730_213353_recalculate_normalized_treatment_prices.up,
    down: migration_20260730_213353_recalculate_normalized_treatment_prices.down,
    name: '20260730_213353_recalculate_normalized_treatment_prices',
  },
  {
    up: migration_20260808_125901_review_schema_snapshot_alignment.up,
    down: migration_20260808_125901_review_schema_snapshot_alignment.down,
    name: '20260808_125901_review_schema_snapshot_alignment',
  },
  {
    up: migration_20260808_130742_review_versioned_moderation_foundation.up,
    down: migration_20260808_130742_review_versioned_moderation_foundation.down,
    name: '20260808_130742_review_versioned_moderation_foundation',
  },
  {
    up: migration_20260814_102337_clinic_profile_gallery.up,
    down: migration_20260814_102337_clinic_profile_gallery.down,
    name: '20260814_102337_clinic_profile_gallery',
  },
  {
    up: migration_20260824_135226_inquiry_communication_foundation.up,
    down: migration_20260824_135226_inquiry_communication_foundation.down,
    name: '20260824_135226_inquiry_communication_foundation',
  },
  {
    up: migration_20260824_191853_inquiry_moderation_foundation.up,
    down: migration_20260824_191853_inquiry_moderation_foundation.down,
    name: '20260824_191853_inquiry_moderation_foundation',
  },
  {
    up: migration_20260824_193039_inquiry_moderation_audit_events.up,
    down: migration_20260824_193039_inquiry_moderation_audit_events.down,
    name: '20260824_193039_inquiry_moderation_audit_events',
  },
  {
    up: migration_20260824_201842_inquiry_moderation_measure_end.up,
    down: migration_20260824_201842_inquiry_moderation_measure_end.down,
    name: '20260824_201842_inquiry_moderation_measure_end',
  },
  {
    up: migration_20260824_205617_inquiry_retention_deletion_foundation.up,
    down: migration_20260824_205617_inquiry_retention_deletion_foundation.down,
    name: '20260824_205617_inquiry_retention_deletion_foundation',
  },
  {
    up: migration_20260824_205919_inquiry_retention_content_state.up,
    down: migration_20260824_205919_inquiry_retention_content_state.down,
    name: '20260824_205919_inquiry_retention_content_state',
  },
  {
    up: migration_20260824_230756_inquiry_retention_active_hold_key.up,
    down: migration_20260824_230756_inquiry_retention_active_hold_key.down,
    name: '20260824_230756_inquiry_retention_active_hold_key',
  },
  {
    up: migration_20260824_233016_inquiry_retention_policy_effective_date.up,
    down: migration_20260824_233016_inquiry_retention_policy_effective_date.down,
    name: '20260824_233016_inquiry_retention_policy_effective_date',
  },
  {
    up: migration_20260824_235512_inquiry_retention_delete_intent_operation.up,
    down: migration_20260824_235512_inquiry_retention_delete_intent_operation.down,
    name: '20260824_235512_inquiry_retention_delete_intent_operation',
  },
  {
    up: migration_20260825_015705_inquiry_command_locks.up,
    down: migration_20260825_015705_inquiry_command_locks.down,
    name: '20260825_015705_inquiry_command_locks',
  },
  {
    up: migration_20260825_054030_inquiry_identity_package_deletion.up,
    down: migration_20260825_054030_inquiry_identity_package_deletion.down,
    name: '20260825_054030_inquiry_identity_package_deletion',
  },
  {
    up: migration_20260905_135339_landing_subscription_pricing_contract.up,
    down: migration_20260905_135339_landing_subscription_pricing_contract.down,
    name: '20260905_135339_landing_subscription_pricing_contract',
  },
  {
    up: migration_20260907_091852_remove_search_compatibility.up,
    down: migration_20260907_091852_remove_search_compatibility.down,
    name: '20260907_091852_remove_search_compatibility',
  },
  {
    up: migration_20260907_092854_remove_search_contract.up,
    down: migration_20260907_092854_remove_search_contract.down,
    name: '20260907_092854_remove_search_contract',
  },
  {
    up: migration_20260915_214645_transactional_email_acceptance.up,
    down: migration_20260915_214645_transactional_email_acceptance.down,
    name: '20260915_214645_transactional_email_acceptance',
  },
  {
    up: migration_20260916_001253_transactional_email_worker.up,
    down: migration_20260916_001253_transactional_email_worker.down,
    name: '20260916_001253_transactional_email_worker',
  },
  {
    up: migration_20260916_021357_transactional_email_retry.up,
    down: migration_20260916_021357_transactional_email_retry.down,
    name: '20260916_021357_transactional_email_retry',
  },
  {
    up: migration_20260916_050558_transactional_email_event_invariants.up,
    down: migration_20260916_050558_transactional_email_event_invariants.down,
    name: '20260916_050558_transactional_email_event_invariants',
  },
  {
    up: migration_20260927_051347_transactional_email_activation_outcomes.up,
    down: migration_20260927_051347_transactional_email_activation_outcomes.down,
    name: '20260927_051347_transactional_email_activation_outcomes',
  },
  {
    up: migration_20260927_063204_transactional_email_provider_preparation.up,
    down: migration_20260927_063204_transactional_email_provider_preparation.down,
    name: '20260927_063204_transactional_email_provider_preparation',
  },
  {
    up: migration_20260927_070749_transactional_email_delivery_outcomes.up,
    down: migration_20260927_070749_transactional_email_delivery_outcomes.down,
    name: '20260927_070749_transactional_email_delivery_outcomes',
  },
  {
    up: migration_20260927_073954_transactional_email_provider_results.up,
    down: migration_20260927_073954_transactional_email_provider_results.down,
    name: '20260927_073954_transactional_email_provider_results',
  },
  {
    up: migration_20260927_074230_transactional_email_provider_mapping.up,
    down: migration_20260927_074230_transactional_email_provider_mapping.down,
    name: '20260927_074230_transactional_email_provider_mapping',
  },
  {
    up: migration_20260927_091630_transactional_email_suppressions.up,
    down: migration_20260927_091630_transactional_email_suppressions.down,
    name: '20260927_091630_transactional_email_suppressions',
  },
  {
    up: migration_20260929_191230_mcp_posts_mcp_access.up,
    down: migration_20260929_191230_mcp_posts_mcp_access.down,
    name: '20260929_191230_mcp_posts_mcp_access',
  },
  {
    up: migration_20260930_224722_transactional_email_preparation_outcomes.up,
    down: migration_20260930_224722_transactional_email_preparation_outcomes.down,
    name: '20260930_224722_transactional_email_preparation_outcomes',
  },
  {
    up: migration_20261001_123848_auth_actions_lifecycle.up,
    down: migration_20261001_123848_auth_actions_lifecycle.down,
    name: '20261001_123848_auth_actions_lifecycle',
  },
  {
    up: migration_20261001_132351_auth_actions_principal_binding.up,
    down: migration_20261001_132351_auth_actions_principal_binding.down,
    name: '20261001_132351_auth_actions_principal_binding',
  },
  {
    up: migration_20261002_112214_auth_action_product_bindings.up,
    down: migration_20261002_112214_auth_action_product_bindings.down,
    name: '20261002_112214_auth_action_product_bindings',
  },
  {
    up: migration_20261002_115916_patient_verification_correlation.up,
    down: migration_20261002_115916_patient_verification_correlation.down,
    name: '20261002_115916_patient_verification_correlation',
  },
  {
    up: migration_20261002_150524_recovery_request_limits.up,
    down: migration_20261002_150524_recovery_request_limits.down,
    name: '20261002_150524_recovery_request_limits',
  },
  {
    up: migration_20261003_075837_clinic_participation_completion.up,
    down: migration_20261003_075837_clinic_participation_completion.down,
    name: '20261003_075837_clinic_participation_completion',
  },
  {
    up: migration_20261003_104659_clinic_invitation_authorization.up,
    down: migration_20261003_104659_clinic_invitation_authorization.down,
    name: '20261003_104659_clinic_invitation_authorization',
  },
  {
    up: migration_20261011_072913_payload_390_storage_object_key.up,
    down: migration_20261011_072913_payload_390_storage_object_key.down,
    name: '20261011_072913_payload_390_storage_object_key',
  },
  {
    up: migration_20261013_225346_clinic_notification_foundation.up,
    down: migration_20261013_225346_clinic_notification_foundation.down,
    name: '20261013_225346_clinic_notification_foundation',
  },
  {
    up: migration_20261013_232344_clinic_notification_retention_control.up,
    down: migration_20261013_232344_clinic_notification_retention_control.down,
    name: '20261013_232344_clinic_notification_retention_control',
  },
  {
    up: migration_20261013_234505_clinic_notification_scope.up,
    down: migration_20261013_234505_clinic_notification_scope.down,
    name: '20261013_234505_clinic_notification_scope',
  },
  {
    up: migration_20261014_064510_review_notification_transitions.up,
    down: migration_20261014_064510_review_notification_transitions.down,
    name: '20261014_064510_review_notification_transitions',
  },
  {
    up: migration_20261014_083610_review_decision_transitions.up,
    down: migration_20261014_083610_review_decision_transitions.down,
    name: '20261014_083610_review_decision_transitions',
  },
  {
    up: migration_20261017_084048_clinic_staff_identity_activation.up,
    down: migration_20261017_084048_clinic_staff_identity_activation.down,
    name: '20261017_084048_clinic_staff_identity_activation',
  },
  {
    up: migration_20261017_085356_clinic_groups_initial_membership.up,
    down: migration_20261017_085356_clinic_groups_initial_membership.down,
    name: '20261017_085356_clinic_groups_initial_membership',
  },
  {
    up: migration_20261017_091316_clinic_staff_group_assignment.up,
    down: migration_20261017_091316_clinic_staff_group_assignment.down,
    name: '20261017_091316_clinic_staff_group_assignment',
  },
  {
    up: migration_20261017_101649_personal_group_invitation.up,
    down: migration_20261017_101649_personal_group_invitation.down,
    name: '20261017_101649_personal_group_invitation',
  },
  {
    up: migration_20261107_091935_inquiry_preparations.up,
    down: migration_20261107_091935_inquiry_preparations.down,
    name: '20261107_091935_inquiry_preparations',
  },
  {
    up: migration_20261107_123538_settle_inquiry_attempts.up,
    down: migration_20261107_123538_settle_inquiry_attempts.down,
    name: '20261107_123538_settle_inquiry_attempts',
  },
  {
    up: migration_20261108_230722_clinic_profile_mcp_permissions.up,
    down: migration_20261108_230722_clinic_profile_mcp_permissions.down,
    name: '20261108_230722_clinic_profile_mcp_permissions',
  },
  {
    up: migration_20261109_005746_clinic_group_mcp_read.up,
    down: migration_20261109_005746_clinic_group_mcp_read.down,
    name: '20261109_005746_clinic_group_mcp_read',
  },
  {
    up: migration_20261109_100853_read_doctor_image_mcp.up,
    down: migration_20261109_100853_read_doctor_image_mcp.down,
    name: '20261109_100853_read_doctor_image_mcp',
  },
  {
    up: migration_20261111_092853_align_localized_parent_indexes.up,
    down: migration_20261111_092853_align_localized_parent_indexes.down,
    name: '20261111_092853_align_localized_parent_indexes',
  },
  {
    up: migration_20261111_145406_cookie_consent_approved_prompt.up,
    down: migration_20261111_145406_cookie_consent_approved_prompt.down,
    name: '20261111_145406_cookie_consent_approved_prompt',
  },
  {
    up: migration_20261122_215857_localize_page_publication.up,
    down: migration_20261122_215857_localize_page_publication.down,
    name: '20261122_215857_localize_page_publication',
  },
  {
    up: migration_20261122_221913_localize_post_publication.up,
    down: migration_20261122_221913_localize_post_publication.down,
    name: '20261122_221913_localize_post_publication',
  },
  {
    up: migration_20261123_095220_add_redirect_http_status.up,
    down: migration_20261123_095220_add_redirect_http_status.down,
    name: '20261123_095220_add_redirect_http_status',
  },
  {
    up: migration_20261125_151218_repair_empty_german_post_publication.up,
    down: migration_20261125_151218_repair_empty_german_post_publication.down,
    name: '20261125_151218_repair_empty_german_post_publication',
  },
  {
    up: migration_20261126_134943_localize_category_titles.up,
    down: migration_20261126_134943_localize_category_titles.down,
    name: '20261126_134943_localize_category_titles',
  },
  {
    up: migration_20261127_130352_stage_mcp_clinic_onboarding.up,
    down: migration_20261127_130352_stage_mcp_clinic_onboarding.down,
    name: '20261127_130352_stage_mcp_clinic_onboarding',
  },
  {
    up: migration_20261127_132120_blog_editorial_upload.up,
    down: migration_20261127_132120_blog_editorial_upload.down,
    name: '20261127_132120_blog_editorial_upload',
  },
  {
    up: migration_20261127_132530_clinic_onboarding_decision_grant.up,
    down: migration_20261127_132530_clinic_onboarding_decision_grant.down,
    name: '20261127_132530_clinic_onboarding_decision_grant',
  },
  {
    up: migration_20261128_143007_patient_auth_action_locale.up,
    down: migration_20261128_143007_patient_auth_action_locale.down,
    name: '20261128_143007_patient_auth_action_locale',
  },
  {
    up: migration_20261128_145222_localized_comparison_labels.up,
    down: migration_20261128_145222_localized_comparison_labels.down,
    name: '20261128_145222_localized_comparison_labels',
  },
  {
    up: migration_20261128_154949_localized_clinic_profile_overview.up,
    down: migration_20261128_154949_localized_clinic_profile_overview.down,
    name: '20261128_154949_localized_clinic_profile_overview',
  },
  {
    up: migration_20261128_160635_localized_full_home_content.up,
    down: migration_20261128_160635_localized_full_home_content.down,
    name: '20261128_160635_localized_full_home_content',
  },
  {
    up: migration_20261128_161951_localized_clinic_team_profiles.up,
    down: migration_20261128_161951_localized_clinic_team_profiles.down,
    name: '20261128_161951_localized_clinic_team_profiles',
  },
  {
    up: migration_20261128_162629_localized_editorial_landing_pages.up,
    down: migration_20261128_162629_localized_editorial_landing_pages.down,
    name: '20261128_162629_localized_editorial_landing_pages',
  },
  {
    up: migration_20261128_172242_inquiry_journey_locale.up,
    down: migration_20261128_172242_inquiry_journey_locale.down,
    name: '20261128_172242_inquiry_journey_locale',
  },
  {
    up: migration_20261128_205318_independent_editorial_landing_publication.up,
    down: migration_20261128_205318_independent_editorial_landing_publication.down,
    name: '20261128_205318_independent_editorial_landing_publication',
  },
  {
    up: migration_20261130_144935_create_review_reports.up,
    down: migration_20261130_144935_create_review_reports.down,
    name: '20261130_144935_create_review_reports',
  },
  {
    up: migration_20261202_110855_align_payload_identifier_names.up,
    down: migration_20261202_110855_align_payload_identifier_names.down,
    name: '20261202_110855_align_payload_identifier_names',
  },
  {
    up: migration_20261208_130444_drop_transactional_email_suppressions.up,
    down: migration_20261208_130444_drop_transactional_email_suppressions.down,
    name: '20261208_130444_drop_transactional_email_suppressions',
  },
  {
    up: migration_20261208_213236_store_latest_lettermint_event.up,
    down: migration_20261208_213236_store_latest_lettermint_event.down,
    name: '20261208_213236_store_latest_lettermint_event',
  },
  {
    up: migration_20261209_101604_store_lettermint_replay_receipts.up,
    down: migration_20261209_101604_store_lettermint_replay_receipts.down,
    name: '20261209_101604_store_lettermint_replay_receipts',
  },
  {
    up: migration_20261210_083429_remove_legacy_lettermint_event_fields.up,
    down: migration_20261210_083429_remove_legacy_lettermint_event_fields.down,
    name: '20261210_083429_remove_legacy_lettermint_event_fields',
  },
  {
    up: migration_20261211_103549_add_ui_copy_delivery.up,
    down: migration_20261211_103549_add_ui_copy_delivery.down,
    name: '20261211_103549_add_ui_copy_delivery',
  },
  {
    up: migration_20261217_103449_editorial_ai_image_disclosure.up,
    down: migration_20261217_103449_editorial_ai_image_disclosure.down,
    name: '20261217_103449_editorial_ai_image_disclosure',
  },
  {
    up: migration_20261217_164452_mcp_task_grants.up,
    down: migration_20261217_164452_mcp_task_grants.down,
    name: '20261217_164452_mcp_task_grants',
  },
  {
    up: migration_20261221_074424_clinic_visit_facilities.up,
    down: migration_20261221_074424_clinic_visit_facilities.down,
    name: '20261221_074424_clinic_visit_facilities',
  },
  {
    up: migration_20261221_080348_clinic_offer_details.up,
    down: migration_20261221_080348_clinic_offer_details.down,
    name: '20261221_080348_clinic_offer_details',
  },
  {
    up: migration_20261221_082750_clinic_arrival_and_support.up,
    down: migration_20261221_082750_clinic_arrival_and_support.down,
    name: '20261221_082750_clinic_arrival_and_support',
  },
  {
    up: migration_20261221_091707_doctor_inactive_default.up,
    down: migration_20261221_091707_doctor_inactive_default.down,
    name: '20261221_091707_doctor_inactive_default',
  },
  {
    up: migration_20261230_141219_bilingual_public_labels.up,
    down: migration_20261230_141219_bilingual_public_labels.down,
    name: '20261230_141219_bilingual_public_labels',
  },
]
