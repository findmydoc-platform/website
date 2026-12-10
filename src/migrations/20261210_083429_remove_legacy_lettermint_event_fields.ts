import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function assertNoLegacyLettermintEvents(db: Pick<MigrateUpArgs['db'], 'execute'>): Promise<void> {
  await db.execute(sql`
  DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM "public"."transactional_email_events"
      WHERE "provider_event_type" IS NOT NULL
        OR "provider_message_id" IS NOT NULL
        OR "source_occurred_at" IS NOT NULL
        OR ("provider_event_id" IS NOT NULL AND "type" <> 'provider.replay-receipt')
        OR "type" IN (
          'provider.created', 'provider.sent', 'provider.soft-bounced', 'provider.failed',
          'provider.suppressed', 'provider.policy-rejected', 'provider.event-ignored'
        )
    ) THEN
      RAISE EXCEPTION 'Cannot remove Lettermint history fields while legacy provider events exist';
    END IF;
  END $$;`)
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  SET LOCAL lock_timeout = '2s';
  LOCK TABLE "public"."transactional_email_events" IN ACCESS EXCLUSIVE MODE;`)
  await assertNoLegacyLettermintEvents(db)
  await db.execute(sql`
  ALTER TABLE "transactional_email_events" ALTER COLUMN "type" SET DATA TYPE text;
  DROP TYPE "public"."enum_transactional_email_events_type";
  CREATE TYPE "public"."enum_transactional_email_events_type" AS ENUM('command.accepted', 'lease.acquired', 'preparation.completed', 'preparation.failed', 'delivery.attempt-started', 'delivery.retry-scheduled', 'delivery.ambiguous', 'delivery.accepted', 'delivery.delivered', 'delivery.bounced', 'delivery.complained', 'delivery.suppressed', 'delivery.failed', 'delivery.expired', 'payload.scrubbed', 'provider.replay-receipt');
  ALTER TABLE "transactional_email_events" ALTER COLUMN "type" SET DATA TYPE "public"."enum_transactional_email_events_type" USING "type"::"public"."enum_transactional_email_events_type";
  ALTER TABLE "transactional_email_events" DROP COLUMN "provider_event_type";
  ALTER TABLE "transactional_email_events" DROP COLUMN "provider_message_id";
  ALTER TABLE "transactional_email_events" DROP COLUMN "source_occurred_at";`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  SET LOCAL lock_timeout = '2s';
   ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.created' BEFORE 'provider.replay-receipt';
  ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.sent' BEFORE 'provider.replay-receipt';
  ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.soft-bounced' BEFORE 'provider.replay-receipt';
  ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.failed' BEFORE 'provider.replay-receipt';
  ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.suppressed' BEFORE 'provider.replay-receipt';
  ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.policy-rejected' BEFORE 'provider.replay-receipt';
  ALTER TYPE "public"."enum_transactional_email_events_type" ADD VALUE 'provider.event-ignored' BEFORE 'provider.replay-receipt';
  ALTER TABLE "transactional_email_events" ADD COLUMN "provider_event_type" varchar;
  ALTER TABLE "transactional_email_events" ADD COLUMN "provider_message_id" varchar;
  ALTER TABLE "transactional_email_events" ADD COLUMN "source_occurred_at" timestamp(3) with time zone;`)
}
