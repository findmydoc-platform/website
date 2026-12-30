import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "doctors_qualification_translations" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"original" varchar NOT NULL,
  	"label" varchar NOT NULL
  );
  
  CREATE TABLE "accreditation_locales" (
  	"localized_description" jsonb,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "tags_locales" (
  	"display_name" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "platform_content_media_locales" (
  	"localized_alt" varchar,
  	"localized_caption" jsonb,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  ALTER TABLE "medical_specialties_locales" ADD COLUMN "localized_description" varchar;
  ALTER TABLE "treatments_locales" ADD COLUMN "localized_description" jsonb;
  ALTER TABLE "doctors_qualification_translations" ADD CONSTRAINT "doctors_qualification_translations_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."doctors"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "accreditation_locales" ADD CONSTRAINT "accreditation_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."accreditation"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "tags_locales" ADD CONSTRAINT "tags_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "platform_content_media_locales" ADD CONSTRAINT "platform_content_media_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."platform_content_media"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "doctors_qualification_translations_order_idx" ON "doctors_qualification_translations" USING btree ("_order");
  CREATE INDEX "doctors_qualification_translations_parent_id_idx" ON "doctors_qualification_translations" USING btree ("_parent_id");
  CREATE INDEX "doctors_qualification_translations_locale_idx" ON "doctors_qualification_translations" USING btree ("_locale");
  CREATE UNIQUE INDEX "accreditation_locales_locale_parent_id_unique" ON "accreditation_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "accreditation_locales_parent_id_idx" ON "accreditation_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "tags_locales_locale_parent_id_unique" ON "tags_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "tags_locales_parent_id_idx" ON "tags_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "platform_content_media_locales_locale_parent_id_unique" ON "platform_content_media_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "platform_content_media_locales_parent_id_idx" ON "platform_content_media_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "doctors_qualification_translations" CASCADE;
  DROP TABLE "accreditation_locales" CASCADE;
  DROP TABLE "tags_locales" CASCADE;
  DROP TABLE "platform_content_media_locales" CASCADE;
  ALTER TABLE "medical_specialties_locales" DROP COLUMN "localized_description";
  ALTER TABLE "treatments_locales" DROP COLUMN "localized_description";`)
}
