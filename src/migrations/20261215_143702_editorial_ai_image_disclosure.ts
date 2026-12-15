import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_platform_content_media_ai_origin" AS ENUM('generated', 'modified');
  CREATE TYPE "public"."enum_platform_content_media_ai_disclosure" AS ENUM('generated', 'modified');
  ALTER TABLE "platform_content_media" ADD COLUMN "ai_origin" "enum_platform_content_media_ai_origin";
  ALTER TABLE "platform_content_media" ADD COLUMN "ai_disclosure" "enum_platform_content_media_ai_disclosure";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "platform_content_media" DROP COLUMN "ai_origin";
  ALTER TABLE "platform_content_media" DROP COLUMN "ai_disclosure";
  DROP TYPE "public"."enum_platform_content_media_ai_origin";
  DROP TYPE "public"."enum_platform_content_media_ai_disclosure";`)
}
