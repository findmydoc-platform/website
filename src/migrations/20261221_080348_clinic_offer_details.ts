import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "clinictreatments_offer_details_included_services" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "text" varchar NOT NULL
  );

  CREATE TABLE "clinictreatments_offer_details_process_steps" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "text" varchar NOT NULL
  );

  ALTER TABLE "clinictreatments" ADD COLUMN "offer_details_summary" varchar;
  ALTER TABLE "clinictreatments" ADD COLUMN "offer_details_duration" varchar;
  ALTER TABLE "clinictreatments" ADD COLUMN "offer_details_care_coordination" varchar;
  ALTER TABLE "clinictreatments" ADD COLUMN "offer_details_aftercare" varchar;
  ALTER TABLE "clinictreatments" ADD COLUMN "offer_details_exclusions" varchar;
  ALTER TABLE "clinictreatments_offer_details_included_services" ADD CONSTRAINT "clinictreatments_offer_details_included_services_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."clinictreatments"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "clinictreatments_offer_details_process_steps" ADD CONSTRAINT "clinictreatments_offer_details_process_steps_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."clinictreatments"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "clinictreatments_offer_details_included_services_order_idx" ON "clinictreatments_offer_details_included_services" USING btree ("_order");
  CREATE INDEX "clinictreatments_offer_details_included_services_parent_id_idx" ON "clinictreatments_offer_details_included_services" USING btree ("_parent_id");
  CREATE INDEX "clinictreatments_offer_details_process_steps_order_idx" ON "clinictreatments_offer_details_process_steps" USING btree ("_order");
  CREATE INDEX "clinictreatments_offer_details_process_steps_parent_id_idx" ON "clinictreatments_offer_details_process_steps" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "clinictreatments_offer_details_included_services" CASCADE;
  DROP TABLE "clinictreatments_offer_details_process_steps" CASCADE;
  ALTER TABLE "clinictreatments" DROP COLUMN "offer_details_summary";
  ALTER TABLE "clinictreatments" DROP COLUMN "offer_details_duration";
  ALTER TABLE "clinictreatments" DROP COLUMN "offer_details_care_coordination";
  ALTER TABLE "clinictreatments" DROP COLUMN "offer_details_aftercare";
  ALTER TABLE "clinictreatments" DROP COLUMN "offer_details_exclusions";`)
}
