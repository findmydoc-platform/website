import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_platform_content_media_ai_origin_suggestion" AS ENUM('generated', 'modified');
  CREATE TABLE "ai_image_disclosure_settings" (
    "id" serial PRIMARY KEY NOT NULL,
    "updated_at" timestamp(3) with time zone,
    "created_at" timestamp(3) with time zone
  );

  CREATE TABLE "ai_image_disclosure_settings_locales" (
    "generated_explanation" varchar,
    "generated_additional_information" varchar,
    "modified_explanation" varchar,
    "modified_additional_information" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  ALTER TABLE "platform_content_media" ADD COLUMN "ai_origin_suggestion" "enum_platform_content_media_ai_origin_suggestion";
  ALTER TABLE "ai_image_disclosure_settings_locales" ADD CONSTRAINT "ai_image_disclosure_settings_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."ai_image_disclosure_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "ai_image_disclosure_settings_locales_locale_parent_id_unique" ON "ai_image_disclosure_settings_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "ai_image_disclosure_settings_locales_parent_id_idx" ON "ai_image_disclosure_settings_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "ai_image_disclosure_settings" CASCADE;
  DROP TABLE "ai_image_disclosure_settings_locales" CASCADE;
  ALTER TABLE "platform_content_media" DROP COLUMN "ai_origin_suggestion";
  DROP TYPE "public"."enum_platform_content_media_ai_origin_suggestion";`)
}
