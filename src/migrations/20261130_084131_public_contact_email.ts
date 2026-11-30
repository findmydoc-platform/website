import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_transactional_email_outbox_command_type" ADD VALUE 'contact.submission-received';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "transactional_email_outbox" ALTER COLUMN "command_type" SET DATA TYPE text;
  DROP TYPE "public"."enum_transactional_email_outbox_command_type";
  CREATE TYPE "public"."enum_transactional_email_outbox_command_type" AS ENUM('auth.email-verification', 'auth.invitation', 'auth.password-recovery', 'conversation.external-message-received', 'moderation.report-received', 'moderation.report-decided', 'moderation.appeal-received', 'moderation.appeal-decided', 'clinic.registration-received');
  ALTER TABLE "transactional_email_outbox" ALTER COLUMN "command_type" SET DATA TYPE "public"."enum_transactional_email_outbox_command_type" USING "command_type"::"public"."enum_transactional_email_outbox_command_type";`)
}
