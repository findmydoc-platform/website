import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_onboarding_tasks_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_onboarding_tasks_create" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_onboarding_tasks_correct" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_onboarding_tasks_decide" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_gallery_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_gallery_upload" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_gallery_update" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_gallery_publish" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_gallery_delete" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_profiles_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_profiles_edit" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_profiles_accreditation" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_create" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_update_price" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_activate" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_deactivate" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_profiles_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_profiles_create" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_profiles_edit" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_profiles_visibility" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_assignments_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_assignments_manage_specialty" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_assignments_manage_treatment" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_assignments_remove_specialty" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_assignments_remove_treatment" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_images_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_images_read_file" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_images_select" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_images_edit_alt" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_images_upload" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "doctor_images_delete" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "post_editorial_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "post_editorial_create_draft" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "post_editorial_edit_draft" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "post_editorial_publish" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "post_editorial_upload_image" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_countries" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_cities" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_accreditations" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_specialties" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_treatments" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_categories" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_tags" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_editorial_images" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_authors" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "review_search_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "review_cases_read" boolean DEFAULT false;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_onboarding_tasks_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_onboarding_tasks_create";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_onboarding_tasks_correct";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_onboarding_tasks_decide";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_gallery_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_gallery_upload";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_gallery_update";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_gallery_publish";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_gallery_delete";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_profiles_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_profiles_edit";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_profiles_accreditation";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_create";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_update_price";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_activate";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_deactivate";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_profiles_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_profiles_create";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_profiles_edit";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_profiles_visibility";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_assignments_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_assignments_manage_specialty";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_assignments_manage_treatment";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_assignments_remove_specialty";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_assignments_remove_treatment";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_images_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_images_read_file";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_images_select";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_images_edit_alt";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_images_upload";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "doctor_images_delete";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "post_editorial_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "post_editorial_create_draft";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "post_editorial_edit_draft";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "post_editorial_publish";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "post_editorial_upload_image";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_countries";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_cities";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_accreditations";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_specialties";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_treatments";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_categories";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_tags";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_editorial_images";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_authors";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "review_search_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "review_cases_read";`)
}
