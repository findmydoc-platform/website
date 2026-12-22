import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_clinic_profile_drafts_coordination" AS ENUM('german', 'english', 'french', 'spanish', 'italian', 'turkish', 'russian', 'arabic', 'chinese', 'japanese', 'korean', 'portuguese');
  CREATE TYPE "public"."enum_clinic_profile_drafts_written_plans" AS ENUM('german', 'english', 'french', 'spanish', 'italian', 'turkish', 'russian', 'arabic', 'chinese', 'japanese', 'korean', 'portuguese');
  CREATE TYPE "public"."enum_clinic_profile_drafts_interpretation" AS ENUM('german', 'english', 'french', 'spanish', 'italian', 'turkish', 'russian', 'arabic', 'chinese', 'japanese', 'korean', 'portuguese');
  CREATE TYPE "public"."enum_clinics_coordination" AS ENUM('german', 'english', 'french', 'spanish', 'italian', 'turkish', 'russian', 'arabic', 'chinese', 'japanese', 'korean', 'portuguese');
  CREATE TYPE "public"."enum_clinics_written_plans" AS ENUM('german', 'english', 'french', 'spanish', 'italian', 'turkish', 'russian', 'arabic', 'chinese', 'japanese', 'korean', 'portuguese');
  CREATE TYPE "public"."enum_clinics_interpretation" AS ENUM('german', 'english', 'french', 'spanish', 'italian', 'turkish', 'russian', 'arabic', 'chinese', 'japanese', 'korean', 'portuguese');
  CREATE TABLE "clinic_profile_drafts_coordination" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinic_profile_drafts_coordination",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinic_profile_drafts_written_plans" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinic_profile_drafts_written_plans",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinic_profile_drafts_interpretation" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinic_profile_drafts_interpretation",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinics_coordination" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinics_coordination",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinics_written_plans" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinics_written_plans",
    "id" serial PRIMARY KEY NOT NULL
  );

  CREATE TABLE "clinics_interpretation" (
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "value" "enum_clinics_interpretation",
    "id" serial PRIMARY KEY NOT NULL
  );

  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_arrival_airport_travel_minutes" numeric;
  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_arrival_airport_transfer" boolean;
  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_arrival_transfer_conditions" varchar;
  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_arrival_directions" varchar;
  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_international_care_interpretation_available" boolean;
  ALTER TABLE "clinic_profile_drafts" ADD COLUMN "visit_information_international_care_support_notes" varchar;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_arrival_airport_travel_minutes" numeric;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_arrival_airport_transfer" boolean;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_arrival_transfer_conditions" varchar;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_arrival_directions" varchar;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_international_care_interpretation_available" boolean;
  ALTER TABLE "clinics" ADD COLUMN "visit_information_international_care_support_notes" varchar;
  ALTER TABLE "clinic_profile_drafts_coordination" ADD CONSTRAINT "clinic_profile_drafts_coordination_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinic_profile_drafts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinic_profile_drafts_written_plans" ADD CONSTRAINT "clinic_profile_drafts_written_plans_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinic_profile_drafts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinic_profile_drafts_interpretation" ADD CONSTRAINT "clinic_profile_drafts_interpretation_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinic_profile_drafts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinics_coordination" ADD CONSTRAINT "clinics_coordination_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinics_written_plans" ADD CONSTRAINT "clinics_written_plans_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinics_interpretation" ADD CONSTRAINT "clinics_interpretation_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."clinics"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "clinic_profile_drafts_coordination_order_idx" ON "clinic_profile_drafts_coordination" USING btree ("order");
  CREATE INDEX "clinic_profile_drafts_coordination_parent_idx" ON "clinic_profile_drafts_coordination" USING btree ("parent_id");
  CREATE INDEX "clinic_profile_drafts_written_plans_order_idx" ON "clinic_profile_drafts_written_plans" USING btree ("order");
  CREATE INDEX "clinic_profile_drafts_written_plans_parent_idx" ON "clinic_profile_drafts_written_plans" USING btree ("parent_id");
  CREATE INDEX "clinic_profile_drafts_interpretation_order_idx" ON "clinic_profile_drafts_interpretation" USING btree ("order");
  CREATE INDEX "clinic_profile_drafts_interpretation_parent_idx" ON "clinic_profile_drafts_interpretation" USING btree ("parent_id");
  CREATE INDEX "clinics_coordination_order_idx" ON "clinics_coordination" USING btree ("order");
  CREATE INDEX "clinics_coordination_parent_idx" ON "clinics_coordination" USING btree ("parent_id");
  CREATE INDEX "clinics_written_plans_order_idx" ON "clinics_written_plans" USING btree ("order");
  CREATE INDEX "clinics_written_plans_parent_idx" ON "clinics_written_plans" USING btree ("parent_id");
  CREATE INDEX "clinics_interpretation_order_idx" ON "clinics_interpretation" USING btree ("order");
  CREATE INDEX "clinics_interpretation_parent_idx" ON "clinics_interpretation" USING btree ("parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "clinic_profile_drafts_coordination" CASCADE;
  DROP TABLE "clinic_profile_drafts_written_plans" CASCADE;
  DROP TABLE "clinic_profile_drafts_interpretation" CASCADE;
  DROP TABLE "clinics_coordination" CASCADE;
  DROP TABLE "clinics_written_plans" CASCADE;
  DROP TABLE "clinics_interpretation" CASCADE;
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_arrival_airport_travel_minutes";
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_arrival_airport_transfer";
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_arrival_transfer_conditions";
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_arrival_directions";
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_international_care_interpretation_available";
  ALTER TABLE "clinic_profile_drafts" DROP COLUMN "visit_information_international_care_support_notes";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_arrival_airport_travel_minutes";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_arrival_airport_transfer";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_arrival_transfer_conditions";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_arrival_directions";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_international_care_interpretation_available";
  ALTER TABLE "clinics" DROP COLUMN "visit_information_international_care_support_notes";
  DROP TYPE "public"."enum_clinic_profile_drafts_coordination";
  DROP TYPE "public"."enum_clinic_profile_drafts_written_plans";
  DROP TYPE "public"."enum_clinic_profile_drafts_interpretation";
  DROP TYPE "public"."enum_clinics_coordination";
  DROP TYPE "public"."enum_clinics_written_plans";
  DROP TYPE "public"."enum_clinics_interpretation";`)
}
