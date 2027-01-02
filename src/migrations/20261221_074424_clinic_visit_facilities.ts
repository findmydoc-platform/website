import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_clinic_profile_drafts_facilities" AS ENUM('wifi', 'privateRooms', 'companions');
  CREATE TYPE "public"."enum_clinic_profile_drafts_accessibility" AS ENUM('stepFreeEntrance', 'lift', 'accessibleToilet');
  CREATE TYPE "public"."enum_clinics_facilities" AS ENUM('wifi', 'privateRooms', 'companions');
  CREATE TYPE "public"."enum_clinics_accessibility" AS ENUM('stepFreeEntrance', 'lift', 'accessibleToilet');
  CREATE TABLE "clinic_profile_drafts_facilities" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinic_profile_drafts_facilities",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinic_profile_drafts_accessibility" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinic_profile_drafts_accessibility",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinics_facilities" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinics_facilities",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinics_accessibility" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinics_accessibility",
    "id" serial PRIMARY KEY NOT NULL
  );

  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_facilities_inpatient_beds" numeric;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_facilities_inpatient_beds" numeric;
  ALTER TABLE "clinic_profile_drafts_facilities" ADD CONSTRAINT "clinic_profile_drafts_facilities_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinic_profile_drafts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinic_profile_drafts_accessibility" ADD CONSTRAINT "clinic_profile_drafts_accessibility_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinic_profile_drafts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinics_facilities" ADD CONSTRAINT "clinics_facilities_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinics_accessibility" ADD CONSTRAINT "clinics_accessibility_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "clinic_profile_drafts_facilities_order_idx" ON "clinic_profile_drafts_facilities" USING btree ("order");
  CREATE INDEX "clinic_profile_drafts_facilities_parent_idx" ON "clinic_profile_drafts_facilities" USING btree ("parent_id");
  CREATE INDEX "clinic_profile_drafts_accessibility_order_idx" ON "clinic_profile_drafts_accessibility" USING btree ("order");
  CREATE INDEX "clinic_profile_drafts_accessibility_parent_idx" ON "clinic_profile_drafts_accessibility" USING btree ("parent_id");
  CREATE INDEX "clinics_facilities_order_idx" ON "clinics_facilities" USING btree ("order");
  CREATE INDEX "clinics_facilities_parent_idx" ON "clinics_facilities" USING btree ("parent_id");
  CREATE INDEX "clinics_accessibility_order_idx" ON "clinics_accessibility" USING btree ("order");
  CREATE INDEX "clinics_accessibility_parent_idx" ON "clinics_accessibility" USING btree ("parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "clinic_profile_drafts_facilities" CASCADE;
  DROP TABLE "clinic_profile_drafts_accessibility" CASCADE;
  DROP TABLE "clinics_facilities" CASCADE;
  DROP TABLE "clinics_accessibility" CASCADE;
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_facilities_inpatient_beds";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_facilities_inpatient_beds";
  DROP TYPE "public"."enum_clinic_profile_drafts_facilities";
  DROP TYPE "public"."enum_clinic_profile_drafts_accessibility";
  DROP TYPE "public"."enum_clinics_facilities";
  DROP TYPE "public"."enum_clinics_accessibility";`)
}
