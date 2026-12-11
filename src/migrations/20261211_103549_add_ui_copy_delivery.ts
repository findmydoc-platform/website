import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "ui_copy_delivery" (
    "id" serial PRIMARY KEY NOT NULL,
    "singleton" varchar NOT NULL,
    "active_commit" varchar NOT NULL,
    "updated_at" timestamp(3) with time zone,
    "created_at" timestamp(3) with time zone
  );

  CREATE TABLE "ui_copy_delivery_texts" (
    "id" serial PRIMARY KEY NOT NULL,
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "path" varchar NOT NULL,
    "text" varchar
  );

  ALTER TABLE "ui_copy_delivery" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "ui_copy_delivery_texts" ENABLE ROW LEVEL SECURITY;

  ALTER TABLE "ui_copy_delivery_texts" ADD CONSTRAINT "ui_copy_delivery_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."ui_copy_delivery"("id") ON DELETE cascade ON UPDATE no action;
  CREATE UNIQUE INDEX "ui_copy_delivery_singleton_idx" ON "ui_copy_delivery" USING btree ("singleton");
  CREATE INDEX "ui_copy_delivery_texts_order_parent" ON "ui_copy_delivery_texts" USING btree ("order","parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "ui_copy_delivery" CASCADE;
  DROP TABLE "ui_copy_delivery_texts" CASCADE;`)
}
