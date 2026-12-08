import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "transactional_email_outbox" ADD COLUMN "latest_provider_event_id" varchar;
  ALTER TABLE "transactional_email_outbox" ADD COLUMN "latest_provider_event_type" varchar;
  ALTER TABLE "transactional_email_outbox" ADD COLUMN "latest_provider_event_at" timestamp(3) with time zone;
  CREATE UNIQUE INDEX "transactional_email_outbox_latest_provider_event_id_idx" ON "transactional_email_outbox" USING btree ("latest_provider_event_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "transactional_email_outbox_latest_provider_event_id_idx";
  ALTER TABLE "transactional_email_outbox" DROP COLUMN "latest_provider_event_id";
  ALTER TABLE "transactional_email_outbox" DROP COLUMN "latest_provider_event_type";
  ALTER TABLE "transactional_email_outbox" DROP COLUMN "latest_provider_event_at";`)
}
