import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

const migrationName = '20261217_103449_editorial_ai_image_disclosure'
const replacedMigrations = [
  {
    name: '20261215_143702_editorial_ai_image_disclosure',
    schema: sql`
      CREATE TYPE "public"."enum_platform_content_media_ai_origin" AS ENUM('generated', 'modified');
      CREATE TYPE "public"."enum_platform_content_media_ai_disclosure" AS ENUM('generated', 'modified');
      ALTER TABLE "platform_content_media" ADD COLUMN "ai_origin" "enum_platform_content_media_ai_origin";
      ALTER TABLE "platform_content_media" ADD COLUMN "ai_disclosure" "enum_platform_content_media_ai_disclosure";
    `,
  },
  {
    name: '20261215_151133_editorial_ai_image_disclosure_settings_and_suggestion',
    schema: sql`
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
      CREATE INDEX "ai_image_disclosure_settings_locales_parent_id_idx" ON "ai_image_disclosure_settings_locales" USING btree ("_parent_id");
    `,
  },
  {
    name: '20261216_150001_editorial_ai_image_disclosure_placement',
    schema: sql`
      CREATE TYPE "public"."enum_ai_image_disclosure_settings_desktop_placement" AS ENUM('auto', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'below');
      CREATE TYPE "public"."enum_ai_image_disclosure_settings_mobile_placement" AS ENUM('auto', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'below');
      ALTER TABLE "platform_content_media" ADD COLUMN "ai_disclosure_on_image" boolean DEFAULT false;
      ALTER TABLE "ai_image_disclosure_settings" ADD COLUMN "desktop_placement" "enum_ai_image_disclosure_settings_desktop_placement" DEFAULT 'auto';
      ALTER TABLE "ai_image_disclosure_settings" ADD COLUMN "mobile_placement" "enum_ai_image_disclosure_settings_mobile_placement" DEFAULT 'auto';
    `,
  },
  {
    name: '20261217_090240_editorial_ai_image_disclosure_badge_opacity',
    schema: sql`
      ALTER TABLE "ai_image_disclosure_settings" ADD COLUMN "badge_background_opacity" numeric DEFAULT 50;
    `,
  },
]

// The previous PR builds may already have applied a prefix of these changes.
// Keep those changes intact and let Payload replace their records in the same transaction.
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    SELECT pg_advisory_xact_lock(hashtext('findmydoc'), hashtext('editorial_ai_image_disclosure'))
  `)
  const { docs: recorded } = await payload.find({
    collection: 'payload-migrations',
    depth: 0,
    pagination: false,
    req,
    where: { name: { in: [migrationName, ...replacedMigrations.map(({ name }) => name)] } },
    select: { name: true, batch: true },
  })
  const recordedNames = new Set(recorded.map(({ name }) => name))
  if (recordedNames.has(migrationName)) {
    // Payload checks for applied migrations before it opens this transaction.
    throw new Error('Another process applied the AI image disclosure migration. Retry the migration command.')
  }

  const recordedPrefix = replacedMigrations.slice(0, recorded.length)
  if (
    recordedNames.size !== recorded.length ||
    recorded.some(({ batch }) => typeof batch !== 'number' || batch < 1) ||
    !recordedPrefix.every(({ name }) => recordedNames.has(name))
  ) {
    throw new Error('The previous AI image disclosure migrations do not form a valid applied prefix.')
  }

  for (const { schema } of replacedMigrations.slice(recorded.length)) {
    await db.execute(schema)
  }
  for (const { id } of recorded) {
    await payload.delete({ collection: 'payload-migrations', id, req })
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE "ai_image_disclosure_settings_locales";
    DROP TABLE "ai_image_disclosure_settings";
    ALTER TABLE "platform_content_media" DROP COLUMN "ai_origin_suggestion";
    ALTER TABLE "platform_content_media" DROP COLUMN "ai_origin";
    ALTER TABLE "platform_content_media" DROP COLUMN "ai_disclosure";
    ALTER TABLE "platform_content_media" DROP COLUMN "ai_disclosure_on_image";
    DROP TYPE "public"."enum_platform_content_media_ai_origin_suggestion";
    DROP TYPE "public"."enum_platform_content_media_ai_origin";
    DROP TYPE "public"."enum_platform_content_media_ai_disclosure";
    DROP TYPE "public"."enum_ai_image_disclosure_settings_desktop_placement";
    DROP TYPE "public"."enum_ai_image_disclosure_settings_mobile_placement";
  `)
}
