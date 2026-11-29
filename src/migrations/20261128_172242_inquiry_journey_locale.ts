import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_patient_clinic_inquiries_journey_locale" AS ENUM('de', 'en');
  CREATE TYPE "public"."enum_inquiry_preparations_journey_locale" AS ENUM('de', 'en');
  ALTER TABLE "patient_clinic_inquiries" ADD COLUMN "journey_locale" "enum_patient_clinic_inquiries_journey_locale";
  ALTER TABLE "inquiry_preparations" ADD COLUMN "journey_locale" "enum_inquiry_preparations_journey_locale";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "patient_clinic_inquiries" DROP COLUMN "journey_locale";
  ALTER TABLE "inquiry_preparations" DROP COLUMN "journey_locale";
  DROP TYPE "public"."enum_patient_clinic_inquiries_journey_locale";
  DROP TYPE "public"."enum_inquiry_preparations_journey_locale";`)
}
