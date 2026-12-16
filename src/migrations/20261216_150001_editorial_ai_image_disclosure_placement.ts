import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_ai_image_disclosure_settings_desktop_placement" AS ENUM('auto', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'below');
  CREATE TYPE "public"."enum_ai_image_disclosure_settings_mobile_placement" AS ENUM('auto', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'below');
  ALTER TABLE "platform_content_media" ADD COLUMN "ai_disclosure_on_image" boolean DEFAULT false;
  ALTER TABLE "ai_image_disclosure_settings" ADD COLUMN "desktop_placement" "enum_ai_image_disclosure_settings_desktop_placement" DEFAULT 'auto';
  ALTER TABLE "ai_image_disclosure_settings" ADD COLUMN "mobile_placement" "enum_ai_image_disclosure_settings_mobile_placement" DEFAULT 'auto';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "platform_content_media" DROP COLUMN "ai_disclosure_on_image";
  ALTER TABLE "ai_image_disclosure_settings" DROP COLUMN "desktop_placement";
  ALTER TABLE "ai_image_disclosure_settings" DROP COLUMN "mobile_placement";
  DROP TYPE "public"."enum_ai_image_disclosure_settings_desktop_placement";
  DROP TYPE "public"."enum_ai_image_disclosure_settings_mobile_placement";`)
}
