import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_read" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_create" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_update_price" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_activate" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "clinic_treatment_offerings_deactivate" boolean DEFAULT false;
  ALTER TABLE "payload_mcp_api_keys" ADD COLUMN "reference_data_treatments" boolean DEFAULT false;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_read";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_create";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_update_price";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_activate";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "clinic_treatment_offerings_deactivate";
  ALTER TABLE "payload_mcp_api_keys" DROP COLUMN "reference_data_treatments";`)
}
