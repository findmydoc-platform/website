import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_review_reports_status" AS ENUM('pending', 'reviewed');
  CREATE TABLE "review_reports" (
    "id" serial PRIMARY KEY NOT NULL,
    "review_id" integer,
    "reporter_id" integer,
    "reason" varchar NOT NULL,
    "status" "enum_review_reports_status" DEFAULT 'pending' NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "deleted_at" timestamp(3) with time zone
  );
  ALTER TABLE "review_reports" ENABLE ROW LEVEL SECURITY;

  ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_reporter_id_patients_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."patients"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "review_reports_review_idx" ON "review_reports" USING btree ("review_id");
  CREATE INDEX "review_reports_reporter_idx" ON "review_reports" USING btree ("reporter_id");
  CREATE INDEX "review_reports_status_idx" ON "review_reports" USING btree ("status");
  CREATE INDEX "review_reports_updated_at_idx" ON "review_reports" USING btree ("updated_at");
  CREATE INDEX "review_reports_created_at_idx" ON "review_reports" USING btree ("created_at");
  CREATE INDEX "review_reports_deleted_at_idx" ON "review_reports" USING btree ("deleted_at");
  CREATE UNIQUE INDEX "review_reporter_idx" ON "review_reports" USING btree ("review_id","reporter_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "review_reports" CASCADE;
  DROP TYPE "public"."enum_review_reports_status";`)
}
