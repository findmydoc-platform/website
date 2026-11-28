import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_about_landing_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__about_landing_v_published_locale" AS ENUM('en', 'de');
  CREATE TYPE "public"."enum__about_landing_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_partner_landing_features_items_icon" AS ENUM('checkCircle', 'target', 'trendingUp', 'eye');
  CREATE TYPE "public"."enum_partner_landing_team_photo_display" AS ENUM('original', 'grayscale');
  CREATE TYPE "public"."enum_partner_landing_cta_link_type" AS ENUM('reference', 'custom');
  CREATE TYPE "public"."enum_partner_landing_team_cta_link_type" AS ENUM('reference', 'custom');
  CREATE TYPE "public"."enum_partner_landing_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__partner_landing_v_version_features_items_icon" AS ENUM('checkCircle', 'target', 'trendingUp', 'eye');
  CREATE TYPE "public"."enum__partner_landing_v_version_team_photo_display" AS ENUM('original', 'grayscale');
  CREATE TYPE "public"."enum__partner_landing_v_version_cta_link_type" AS ENUM('reference', 'custom');
  CREATE TYPE "public"."enum__partner_landing_v_version_team_cta_link_type" AS ENUM('reference', 'custom');
  CREATE TYPE "public"."enum__partner_landing_v_published_locale" AS ENUM('en', 'de');
  CREATE TYPE "public"."enum__partner_landing_v_version_status" AS ENUM('draft', 'published');
  CREATE TABLE "about_landing_why_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL
  );

  CREATE TABLE "about_landing_why_items_locales" (
    "text" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "about_landing_team" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "name" varchar,
    "image_id" integer
  );

  CREATE TABLE "about_landing_team_locales" (
    "role" varchar,
    "image_alt" varchar,
    "what_we_do" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "about_landing_transparency_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL
  );

  CREATE TABLE "about_landing_transparency_items_locales" (
    "text" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "about_landing" (
    "id" serial PRIMARY KEY NOT NULL,
    "hero_image_id" integer,
    "updated_at" timestamp(3) with time zone,
    "created_at" timestamp(3) with time zone
  );

  CREATE TABLE "about_landing_locales" (
    "seo_title" varchar,
    "seo_description" varchar,
    "hero_title" varchar,
    "hero_description" varchar,
    "hero_image_alt" varchar,
    "why_title" varchar,
    "transparency_title" varchar,
    "_status" "enum_about_landing_status" DEFAULT 'draft',
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_about_landing_v_version_why_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "_uuid" varchar
  );

  CREATE TABLE "_about_landing_v_version_why_items_locales" (
    "text" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_about_landing_v_version_team" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "name" varchar,
    "image_id" integer,
    "_uuid" varchar
  );

  CREATE TABLE "_about_landing_v_version_team_locales" (
    "role" varchar,
    "image_alt" varchar,
    "what_we_do" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_about_landing_v_version_transparency_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "_uuid" varchar
  );

  CREATE TABLE "_about_landing_v_version_transparency_items_locales" (
    "text" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_about_landing_v" (
    "id" serial PRIMARY KEY NOT NULL,
    "version_hero_image_id" integer,
    "version_updated_at" timestamp(3) with time zone,
    "version_created_at" timestamp(3) with time zone,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "snapshot" boolean,
    "published_locale" "enum__about_landing_v_published_locale",
    "latest" boolean
  );

  CREATE TABLE "_about_landing_v_locales" (
    "version_seo_title" varchar,
    "version_seo_description" varchar,
    "version_hero_title" varchar,
    "version_hero_description" varchar,
    "version_hero_image_alt" varchar,
    "version_why_title" varchar,
    "version_transparency_title" varchar,
    "version__status" "enum__about_landing_v_version_status" DEFAULT 'draft',
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "partner_landing_features_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "icon" "enum_partner_landing_features_items_icon"
  );

  CREATE TABLE "partner_landing_features_items_locales" (
    "title" varchar,
    "subtitle" varchar,
    "description" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "partner_landing_process_steps" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "step" numeric,
    "image_id" integer
  );

  CREATE TABLE "partner_landing_process_steps_locales" (
    "title" varchar,
    "description" varchar,
    "image_alt" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "partner_landing_team" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "name" varchar,
    "image_id" integer,
    "is_photo" boolean DEFAULT true,
    "photo_display" "enum_partner_landing_team_photo_display" DEFAULT 'grayscale',
    "socials_meta" varchar,
    "socials_x" varchar,
    "socials_instagram" varchar,
    "socials_linkedin" varchar,
    "socials_github" varchar
  );

  CREATE TABLE "partner_landing_team_locales" (
    "role" varchar,
    "image_alt" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "partner_landing_testimonials" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "author" varchar,
    "image_id" integer
  );

  CREATE TABLE "partner_landing_testimonials_locales" (
    "quote" varchar,
    "role" varchar,
    "image_alt" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "partner_landing_faq_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL
  );

  CREATE TABLE "partner_landing_faq_items_locales" (
    "question" varchar,
    "answer" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" varchar NOT NULL
  );

  CREATE TABLE "partner_landing" (
    "id" serial PRIMARY KEY NOT NULL,
    "hero_image_id" integer,
    "cta_link_type" "enum_partner_landing_cta_link_type" DEFAULT 'reference',
    "cta_link_new_tab" boolean,
    "team_cta_link_type" "enum_partner_landing_team_cta_link_type" DEFAULT 'reference',
    "team_cta_link_new_tab" boolean,
    "updated_at" timestamp(3) with time zone,
    "created_at" timestamp(3) with time zone
  );

  CREATE TABLE "partner_landing_locales" (
    "seo_title" varchar,
    "seo_description" varchar,
    "hero_title" varchar,
    "hero_description" varchar,
    "hero_image_alt" varchar,
    "features_title" varchar,
    "features_description" varchar,
    "process_title" varchar,
    "process_subtitle" varchar,
    "categories_intro_title" varchar,
    "categories_intro_description" varchar,
    "cta_title" varchar,
    "cta_button_text" varchar,
    "cta_link_url" varchar,
    "team_intro_title" varchar,
    "team_intro_description" varchar,
    "team_cta_button_text" varchar,
    "team_cta_link_url" varchar,
    "testimonials_intro_title" varchar,
    "testimonials_intro_description" varchar,
    "faq_title" varchar,
    "faq_description" varchar,
    "blog_teaser_title" varchar,
    "blog_teaser_description" varchar,
    "registration_intro_title" varchar,
    "registration_intro_description" varchar,
    "contact_title" varchar,
    "contact_description" varchar,
    "_status" "enum_partner_landing_status" DEFAULT 'draft',
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "partner_landing_rels" (
    "id" serial PRIMARY KEY NOT NULL,
    "order" integer,
    "parent_id" integer NOT NULL,
    "path" varchar NOT NULL,
    "pages_id" integer,
    "posts_id" integer
  );

  CREATE TABLE "_partner_landing_v_version_features_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "icon" "enum__partner_landing_v_version_features_items_icon",
    "_uuid" varchar
  );

  CREATE TABLE "_partner_landing_v_version_features_items_locales" (
    "title" varchar,
    "subtitle" varchar,
    "description" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_partner_landing_v_version_process_steps" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "step" numeric,
    "image_id" integer,
    "_uuid" varchar
  );

  CREATE TABLE "_partner_landing_v_version_process_steps_locales" (
    "title" varchar,
    "description" varchar,
    "image_alt" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_partner_landing_v_version_team" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "name" varchar,
    "image_id" integer,
    "is_photo" boolean DEFAULT true,
    "photo_display" "enum__partner_landing_v_version_team_photo_display" DEFAULT 'grayscale',
    "socials_meta" varchar,
    "socials_x" varchar,
    "socials_instagram" varchar,
    "socials_linkedin" varchar,
    "socials_github" varchar,
    "_uuid" varchar
  );

  CREATE TABLE "_partner_landing_v_version_team_locales" (
    "role" varchar,
    "image_alt" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_partner_landing_v_version_testimonials" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "author" varchar,
    "image_id" integer,
    "_uuid" varchar
  );

  CREATE TABLE "_partner_landing_v_version_testimonials_locales" (
    "quote" varchar,
    "role" varchar,
    "image_alt" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_partner_landing_v_version_faq_items" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "_uuid" varchar
  );

  CREATE TABLE "_partner_landing_v_version_faq_items_locales" (
    "question" varchar,
    "answer" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_partner_landing_v" (
    "id" serial PRIMARY KEY NOT NULL,
    "version_hero_image_id" integer,
    "version_cta_link_type" "enum__partner_landing_v_version_cta_link_type" DEFAULT 'reference',
    "version_cta_link_new_tab" boolean,
    "version_team_cta_link_type" "enum__partner_landing_v_version_team_cta_link_type" DEFAULT 'reference',
    "version_team_cta_link_new_tab" boolean,
    "version_updated_at" timestamp(3) with time zone,
    "version_created_at" timestamp(3) with time zone,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "snapshot" boolean,
    "published_locale" "enum__partner_landing_v_published_locale",
    "latest" boolean
  );

  CREATE TABLE "_partner_landing_v_locales" (
    "version_seo_title" varchar,
    "version_seo_description" varchar,
    "version_hero_title" varchar,
    "version_hero_description" varchar,
    "version_hero_image_alt" varchar,
    "version_features_title" varchar,
    "version_features_description" varchar,
    "version_process_title" varchar,
    "version_process_subtitle" varchar,
    "version_categories_intro_title" varchar,
    "version_categories_intro_description" varchar,
    "version_cta_title" varchar,
    "version_cta_button_text" varchar,
    "version_cta_link_url" varchar,
    "version_team_intro_title" varchar,
    "version_team_intro_description" varchar,
    "version_team_cta_button_text" varchar,
    "version_team_cta_link_url" varchar,
    "version_testimonials_intro_title" varchar,
    "version_testimonials_intro_description" varchar,
    "version_faq_title" varchar,
    "version_faq_description" varchar,
    "version_blog_teaser_title" varchar,
    "version_blog_teaser_description" varchar,
    "version_registration_intro_title" varchar,
    "version_registration_intro_description" varchar,
    "version_contact_title" varchar,
    "version_contact_description" varchar,
    "version__status" "enum__partner_landing_v_version_status" DEFAULT 'draft',
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_partner_landing_v_rels" (
    "id" serial PRIMARY KEY NOT NULL,
    "order" integer,
    "parent_id" integer NOT NULL,
    "path" varchar NOT NULL,
    "pages_id" integer,
    "posts_id" integer
  );

  ALTER TABLE "about_landing_why_items" ADD CONSTRAINT "about_landing_why_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_landing_why_items_locales" ADD CONSTRAINT "about_landing_why_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing_why_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_landing_team" ADD CONSTRAINT "about_landing_team_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_landing_team" ADD CONSTRAINT "about_landing_team_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_landing_team_locales" ADD CONSTRAINT "about_landing_team_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing_team"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_landing_transparency_items" ADD CONSTRAINT "about_landing_transparency_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_landing_transparency_items_locales" ADD CONSTRAINT "about_landing_transparency_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing_transparency_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_landing" ADD CONSTRAINT "about_landing_hero_image_id_platform_content_media_id_fk" FOREIGN KEY ("hero_image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_landing_locales" ADD CONSTRAINT "about_landing_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_why_items" ADD CONSTRAINT "_about_landing_v_version_why_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_why_items_locales" ADD CONSTRAINT "_about_landing_v_version_why_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v_version_why_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_team" ADD CONSTRAINT "_about_landing_v_version_team_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_team" ADD CONSTRAINT "_about_landing_v_version_team_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_team_locales" ADD CONSTRAINT "_about_landing_v_version_team_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v_version_team"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_transparency_items" ADD CONSTRAINT "_about_landing_v_version_transparency_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v_version_transparency_items_locales" ADD CONSTRAINT "_about_landing_v_version_transparency_items_locales_paren_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v_version_transparency_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_landing_v" ADD CONSTRAINT "_about_landing_v_version_hero_image_id_platform_content_media_id_fk" FOREIGN KEY ("version_hero_image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_landing_v_locales" ADD CONSTRAINT "_about_landing_v_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_features_items" ADD CONSTRAINT "partner_landing_features_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_features_items_locales" ADD CONSTRAINT "partner_landing_features_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing_features_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_process_steps" ADD CONSTRAINT "partner_landing_process_steps_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "partner_landing_process_steps" ADD CONSTRAINT "partner_landing_process_steps_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_process_steps_locales" ADD CONSTRAINT "partner_landing_process_steps_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing_process_steps"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_team" ADD CONSTRAINT "partner_landing_team_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "partner_landing_team" ADD CONSTRAINT "partner_landing_team_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_team_locales" ADD CONSTRAINT "partner_landing_team_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing_team"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_testimonials" ADD CONSTRAINT "partner_landing_testimonials_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "partner_landing_testimonials" ADD CONSTRAINT "partner_landing_testimonials_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_testimonials_locales" ADD CONSTRAINT "partner_landing_testimonials_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing_testimonials"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_faq_items" ADD CONSTRAINT "partner_landing_faq_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_faq_items_locales" ADD CONSTRAINT "partner_landing_faq_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing_faq_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing" ADD CONSTRAINT "partner_landing_hero_image_id_platform_content_media_id_fk" FOREIGN KEY ("hero_image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "partner_landing_locales" ADD CONSTRAINT "partner_landing_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_rels" ADD CONSTRAINT "partner_landing_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."partner_landing"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_rels" ADD CONSTRAINT "partner_landing_rels_pages_fk" FOREIGN KEY ("pages_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partner_landing_rels" ADD CONSTRAINT "partner_landing_rels_posts_fk" FOREIGN KEY ("posts_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_features_items" ADD CONSTRAINT "_partner_landing_v_version_features_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_features_items_locales" ADD CONSTRAINT "_partner_landing_v_version_features_items_locales_parent__fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v_version_features_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_process_steps" ADD CONSTRAINT "_partner_landing_v_version_process_steps_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_process_steps" ADD CONSTRAINT "_partner_landing_v_version_process_steps_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_process_steps_locales" ADD CONSTRAINT "_partner_landing_v_version_process_steps_locales_parent_i_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v_version_process_steps"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_team" ADD CONSTRAINT "_partner_landing_v_version_team_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_team" ADD CONSTRAINT "_partner_landing_v_version_team_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_team_locales" ADD CONSTRAINT "_partner_landing_v_version_team_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v_version_team"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_testimonials" ADD CONSTRAINT "_partner_landing_v_version_testimonials_image_id_platform_content_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_testimonials" ADD CONSTRAINT "_partner_landing_v_version_testimonials_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_testimonials_locales" ADD CONSTRAINT "_partner_landing_v_version_testimonials_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v_version_testimonials"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_faq_items" ADD CONSTRAINT "_partner_landing_v_version_faq_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_version_faq_items_locales" ADD CONSTRAINT "_partner_landing_v_version_faq_items_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v_version_faq_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v" ADD CONSTRAINT "_partner_landing_v_version_hero_image_id_platform_content_media_id_fk" FOREIGN KEY ("version_hero_image_id") REFERENCES "public"."platform_content_media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_locales" ADD CONSTRAINT "_partner_landing_v_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_rels" ADD CONSTRAINT "_partner_landing_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_partner_landing_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_rels" ADD CONSTRAINT "_partner_landing_v_rels_pages_fk" FOREIGN KEY ("pages_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_partner_landing_v_rels" ADD CONSTRAINT "_partner_landing_v_rels_posts_fk" FOREIGN KEY ("posts_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "about_landing_why_items_order_idx" ON "about_landing_why_items" USING btree ("_order");
  CREATE INDEX "about_landing_why_items_parent_id_idx" ON "about_landing_why_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "about_landing_why_items_locales_locale_parent_id_unique" ON "about_landing_why_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "about_landing_why_items_locales_parent_id_idx" ON "about_landing_why_items_locales" USING btree ("_parent_id");
  CREATE INDEX "about_landing_team_order_idx" ON "about_landing_team" USING btree ("_order");
  CREATE INDEX "about_landing_team_parent_id_idx" ON "about_landing_team" USING btree ("_parent_id");
  CREATE INDEX "about_landing_team_image_idx" ON "about_landing_team" USING btree ("image_id");
  CREATE UNIQUE INDEX "about_landing_team_locales_locale_parent_id_unique" ON "about_landing_team_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "about_landing_team_locales_parent_id_idx" ON "about_landing_team_locales" USING btree ("_parent_id");
  CREATE INDEX "about_landing_transparency_items_order_idx" ON "about_landing_transparency_items" USING btree ("_order");
  CREATE INDEX "about_landing_transparency_items_parent_id_idx" ON "about_landing_transparency_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "about_landing_transparency_items_locales_locale_parent_id_un" ON "about_landing_transparency_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "about_landing_transparency_items_locales_parent_id_idx" ON "about_landing_transparency_items_locales" USING btree ("_parent_id");
  CREATE INDEX "about_landing_hero_hero_image_idx" ON "about_landing" USING btree ("hero_image_id");
  CREATE INDEX "about_landing__status_idx" ON "about_landing_locales" USING btree ("_status","_locale");
  CREATE UNIQUE INDEX "about_landing_locales_locale_parent_id_unique" ON "about_landing_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "about_landing_locales_parent_id_idx" ON "about_landing_locales" USING btree ("_parent_id");
  CREATE INDEX "_about_landing_v_version_why_items_order_idx" ON "_about_landing_v_version_why_items" USING btree ("_order");
  CREATE INDEX "_about_landing_v_version_why_items_parent_id_idx" ON "_about_landing_v_version_why_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "_about_landing_v_version_why_items_locales_locale_parent_id_" ON "_about_landing_v_version_why_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_about_landing_v_version_why_items_locales_parent_id_idx" ON "_about_landing_v_version_why_items_locales" USING btree ("_parent_id");
  CREATE INDEX "_about_landing_v_version_team_order_idx" ON "_about_landing_v_version_team" USING btree ("_order");
  CREATE INDEX "_about_landing_v_version_team_parent_id_idx" ON "_about_landing_v_version_team" USING btree ("_parent_id");
  CREATE INDEX "_about_landing_v_version_team_image_idx" ON "_about_landing_v_version_team" USING btree ("image_id");
  CREATE UNIQUE INDEX "_about_landing_v_version_team_locales_locale_parent_id_uniqu" ON "_about_landing_v_version_team_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_about_landing_v_version_team_locales_parent_id_idx" ON "_about_landing_v_version_team_locales" USING btree ("_parent_id");
  CREATE INDEX "_about_landing_v_version_transparency_items_order_idx" ON "_about_landing_v_version_transparency_items" USING btree ("_order");
  CREATE INDEX "_about_landing_v_version_transparency_items_parent_id_idx" ON "_about_landing_v_version_transparency_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "_about_landing_v_version_transparency_items_locales_locale_p" ON "_about_landing_v_version_transparency_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_about_landing_v_version_transparency_items_locales_pare_idx" ON "_about_landing_v_version_transparency_items_locales" USING btree ("_parent_id");
  CREATE INDEX "_about_landing_v_version_hero_version_hero_image_idx" ON "_about_landing_v" USING btree ("version_hero_image_id");
  CREATE INDEX "_about_landing_v_created_at_idx" ON "_about_landing_v" USING btree ("created_at");
  CREATE INDEX "_about_landing_v_updated_at_idx" ON "_about_landing_v" USING btree ("updated_at");
  CREATE INDEX "_about_landing_v_snapshot_idx" ON "_about_landing_v" USING btree ("snapshot");
  CREATE INDEX "_about_landing_v_published_locale_idx" ON "_about_landing_v" USING btree ("published_locale");
  CREATE INDEX "_about_landing_v_latest_idx" ON "_about_landing_v" USING btree ("latest");
  CREATE INDEX "_about_landing_v_version_version__status_idx" ON "_about_landing_v_locales" USING btree ("version__status","_locale");
  CREATE UNIQUE INDEX "_about_landing_v_locales_locale_parent_id_unique" ON "_about_landing_v_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_about_landing_v_locales_parent_id_idx" ON "_about_landing_v_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_features_items_order_idx" ON "partner_landing_features_items" USING btree ("_order");
  CREATE INDEX "partner_landing_features_items_parent_id_idx" ON "partner_landing_features_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "partner_landing_features_items_locales_locale_parent_id_uniq" ON "partner_landing_features_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "partner_landing_features_items_locales_parent_id_idx" ON "partner_landing_features_items_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_process_steps_order_idx" ON "partner_landing_process_steps" USING btree ("_order");
  CREATE INDEX "partner_landing_process_steps_parent_id_idx" ON "partner_landing_process_steps" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_process_steps_image_idx" ON "partner_landing_process_steps" USING btree ("image_id");
  CREATE UNIQUE INDEX "partner_landing_process_steps_locales_locale_parent_id_uniqu" ON "partner_landing_process_steps_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "partner_landing_process_steps_locales_parent_id_idx" ON "partner_landing_process_steps_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_team_order_idx" ON "partner_landing_team" USING btree ("_order");
  CREATE INDEX "partner_landing_team_parent_id_idx" ON "partner_landing_team" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_team_image_idx" ON "partner_landing_team" USING btree ("image_id");
  CREATE UNIQUE INDEX "partner_landing_team_locales_locale_parent_id_unique" ON "partner_landing_team_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "partner_landing_team_locales_parent_id_idx" ON "partner_landing_team_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_testimonials_order_idx" ON "partner_landing_testimonials" USING btree ("_order");
  CREATE INDEX "partner_landing_testimonials_parent_id_idx" ON "partner_landing_testimonials" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_testimonials_image_idx" ON "partner_landing_testimonials" USING btree ("image_id");
  CREATE UNIQUE INDEX "partner_landing_testimonials_locales_locale_parent_id_unique" ON "partner_landing_testimonials_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "partner_landing_testimonials_locales_parent_id_idx" ON "partner_landing_testimonials_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_faq_items_order_idx" ON "partner_landing_faq_items" USING btree ("_order");
  CREATE INDEX "partner_landing_faq_items_parent_id_idx" ON "partner_landing_faq_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "partner_landing_faq_items_locales_locale_parent_id_unique" ON "partner_landing_faq_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "partner_landing_faq_items_locales_parent_id_idx" ON "partner_landing_faq_items_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_hero_hero_image_idx" ON "partner_landing" USING btree ("hero_image_id");
  CREATE INDEX "partner_landing__status_idx" ON "partner_landing_locales" USING btree ("_status","_locale");
  CREATE UNIQUE INDEX "partner_landing_locales_locale_parent_id_unique" ON "partner_landing_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "partner_landing_locales_parent_id_idx" ON "partner_landing_locales" USING btree ("_parent_id");
  CREATE INDEX "partner_landing_rels_order_idx" ON "partner_landing_rels" USING btree ("order");
  CREATE INDEX "partner_landing_rels_parent_idx" ON "partner_landing_rels" USING btree ("parent_id");
  CREATE INDEX "partner_landing_rels_path_idx" ON "partner_landing_rels" USING btree ("path");
  CREATE INDEX "partner_landing_rels_pages_id_idx" ON "partner_landing_rels" USING btree ("pages_id");
  CREATE INDEX "partner_landing_rels_posts_id_idx" ON "partner_landing_rels" USING btree ("posts_id");
  CREATE INDEX "_partner_landing_v_version_features_items_order_idx" ON "_partner_landing_v_version_features_items" USING btree ("_order");
  CREATE INDEX "_partner_landing_v_version_features_items_parent_id_idx" ON "_partner_landing_v_version_features_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "_partner_landing_v_version_features_items_locales_locale_par" ON "_partner_landing_v_version_features_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_partner_landing_v_version_features_items_locales_parent_idx" ON "_partner_landing_v_version_features_items_locales" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_process_steps_order_idx" ON "_partner_landing_v_version_process_steps" USING btree ("_order");
  CREATE INDEX "_partner_landing_v_version_process_steps_parent_id_idx" ON "_partner_landing_v_version_process_steps" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_process_steps_image_idx" ON "_partner_landing_v_version_process_steps" USING btree ("image_id");
  CREATE UNIQUE INDEX "_partner_landing_v_version_process_steps_locales_locale_pare" ON "_partner_landing_v_version_process_steps_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_partner_landing_v_version_process_steps_locales_parent__idx" ON "_partner_landing_v_version_process_steps_locales" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_team_order_idx" ON "_partner_landing_v_version_team" USING btree ("_order");
  CREATE INDEX "_partner_landing_v_version_team_parent_id_idx" ON "_partner_landing_v_version_team" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_team_image_idx" ON "_partner_landing_v_version_team" USING btree ("image_id");
  CREATE UNIQUE INDEX "_partner_landing_v_version_team_locales_locale_parent_id_uni" ON "_partner_landing_v_version_team_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_partner_landing_v_version_team_locales_parent_id_idx" ON "_partner_landing_v_version_team_locales" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_testimonials_order_idx" ON "_partner_landing_v_version_testimonials" USING btree ("_order");
  CREATE INDEX "_partner_landing_v_version_testimonials_parent_id_idx" ON "_partner_landing_v_version_testimonials" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_testimonials_image_idx" ON "_partner_landing_v_version_testimonials" USING btree ("image_id");
  CREATE UNIQUE INDEX "_partner_landing_v_version_testimonials_locales_locale_paren" ON "_partner_landing_v_version_testimonials_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_partner_landing_v_version_testimonials_locales_parent_i_idx" ON "_partner_landing_v_version_testimonials_locales" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_faq_items_order_idx" ON "_partner_landing_v_version_faq_items" USING btree ("_order");
  CREATE INDEX "_partner_landing_v_version_faq_items_parent_id_idx" ON "_partner_landing_v_version_faq_items" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "_partner_landing_v_version_faq_items_locales_locale_parent_i" ON "_partner_landing_v_version_faq_items_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_partner_landing_v_version_faq_items_locales_parent_id_idx" ON "_partner_landing_v_version_faq_items_locales" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_version_hero_version_hero_image_idx" ON "_partner_landing_v" USING btree ("version_hero_image_id");
  CREATE INDEX "_partner_landing_v_created_at_idx" ON "_partner_landing_v" USING btree ("created_at");
  CREATE INDEX "_partner_landing_v_updated_at_idx" ON "_partner_landing_v" USING btree ("updated_at");
  CREATE INDEX "_partner_landing_v_snapshot_idx" ON "_partner_landing_v" USING btree ("snapshot");
  CREATE INDEX "_partner_landing_v_published_locale_idx" ON "_partner_landing_v" USING btree ("published_locale");
  CREATE INDEX "_partner_landing_v_latest_idx" ON "_partner_landing_v" USING btree ("latest");
  CREATE INDEX "_partner_landing_v_version_version__status_idx" ON "_partner_landing_v_locales" USING btree ("version__status","_locale");
  CREATE UNIQUE INDEX "_partner_landing_v_locales_locale_parent_id_unique" ON "_partner_landing_v_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_partner_landing_v_locales_parent_id_idx" ON "_partner_landing_v_locales" USING btree ("_parent_id");
  CREATE INDEX "_partner_landing_v_rels_order_idx" ON "_partner_landing_v_rels" USING btree ("order");
  CREATE INDEX "_partner_landing_v_rels_parent_idx" ON "_partner_landing_v_rels" USING btree ("parent_id");
  CREATE INDEX "_partner_landing_v_rels_path_idx" ON "_partner_landing_v_rels" USING btree ("path");
  CREATE INDEX "_partner_landing_v_rels_pages_id_idx" ON "_partner_landing_v_rels" USING btree ("pages_id");
  CREATE INDEX "_partner_landing_v_rels_posts_id_idx" ON "_partner_landing_v_rels" USING btree ("posts_id");`)
  await backfillEditorialLandingPublication(db)
}

export async function backfillEditorialLandingPublication(db: MigrateUpArgs['db']): Promise<void> {
  // Preserve the original field values, row identities, and public availability
  // of both fixed routes. Prefer localized edits over the old shared content.
  await db.execute(sql`
  INSERT INTO "about_landing" ("id", "hero_image_id", "updated_at", "created_at")
  SELECT legacy."id", legacy."about_hero_image_id", legacy."updated_at", legacy."created_at"
  FROM "landing_pages" AS legacy
  WHERE legacy."about_hero_title" IS NOT NULL
    OR legacy."about_hero_image_id" IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM "landing_pages_locales" loc
      WHERE loc."_parent_id" = legacy.id AND loc."about_hero_title" IS NOT NULL
    )
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "about_landing_locales" (
    "_locale", "_parent_id", "_status",
    "seo_title", "seo_description", "hero_title", "hero_description", "hero_image_alt", "why_title", "transparency_title"
  )
  SELECT language.locale, legacy.id,
    CASE WHEN btrim(COALESCE(localized."about_hero_title", legacy."about_hero_title", '')) <> ''
         THEN 'published' ELSE 'draft' END::"enum_about_landing_status",
    COALESCE(localized."about_seo_title", legacy."about_seo_title"), COALESCE(localized."about_seo_description", legacy."about_seo_description"), COALESCE(localized."about_hero_title", legacy."about_hero_title"), COALESCE(localized."about_hero_description", legacy."about_hero_description"), localized."about_hero_image_alt", COALESCE(localized."about_why_title", legacy."about_why_title"), COALESCE(localized."about_transparency_title", legacy."about_transparency_title")
  FROM "landing_pages" AS legacy
  JOIN "about_landing" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "about_landing_why_items" ("_order", "_parent_id", "id")
  SELECT legacy."_order", legacy."_parent_id", legacy."id"
  FROM "landing_pages_about_why_items" AS legacy
  JOIN "about_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "about_landing_why_items_locales" ("_locale", "_parent_id", "text")
  SELECT language.locale, legacy.id, COALESCE(localized."text", legacy."text")
  FROM "landing_pages_about_why_items" AS legacy
  JOIN "about_landing_why_items" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_about_why_items_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "about_landing_team" ("_order", "_parent_id", "id", "name", "image_id")
  SELECT legacy."_order", legacy."_parent_id", legacy."id", legacy."name", legacy."image_id"
  FROM "landing_pages_about_team" AS legacy
  JOIN "about_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "about_landing_team_locales" ("_locale", "_parent_id", "role", "image_alt", "what_we_do")
  SELECT language.locale, legacy.id, COALESCE(localized."role", legacy."role"), localized."image_alt", COALESCE(localized."what_we_do", legacy."what_we_do")
  FROM "landing_pages_about_team" AS legacy
  JOIN "about_landing_team" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_about_team_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "about_landing_transparency_items" ("_order", "_parent_id", "id")
  SELECT legacy."_order", legacy."_parent_id", legacy."id"
  FROM "landing_pages_about_transparency_items" AS legacy
  JOIN "about_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "about_landing_transparency_items_locales" ("_locale", "_parent_id", "text")
  SELECT language.locale, legacy.id, COALESCE(localized."text", legacy."text")
  FROM "landing_pages_about_transparency_items" AS legacy
  JOIN "about_landing_transparency_items" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_about_transparency_items_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  SELECT setval(pg_get_serial_sequence('about_landing', 'id'), MAX(id))
  FROM "about_landing"
  HAVING MAX(id) IS NOT NULL;

  INSERT INTO "partner_landing" ("id", "hero_image_id", "cta_link_type", "cta_link_new_tab", "team_cta_link_type", "team_cta_link_new_tab", "updated_at", "created_at")
  SELECT legacy."id", legacy."clinic_partners_hero_image_id", legacy."clinic_partners_cta_link_type"::text::"enum_partner_landing_cta_link_type", legacy."clinic_partners_cta_link_new_tab", legacy."clinic_partners_team_cta_link_type"::text::"enum_partner_landing_team_cta_link_type", legacy."clinic_partners_team_cta_link_new_tab", legacy."updated_at", legacy."created_at"
  FROM "landing_pages" AS legacy
  WHERE legacy."clinic_partners_hero_title" IS NOT NULL
    OR legacy."clinic_partners_hero_image_id" IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM "landing_pages_locales" loc
      WHERE loc."_parent_id" = legacy.id AND loc."clinic_partners_hero_title" IS NOT NULL
    )
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "partner_landing_locales" (
    "_locale", "_parent_id", "_status",
    "seo_title", "seo_description", "hero_title", "hero_description", "hero_image_alt", "features_title", "features_description", "process_title", "process_subtitle", "categories_intro_title", "categories_intro_description", "cta_title", "cta_button_text", "cta_link_url", "team_intro_title", "team_intro_description", "team_cta_button_text", "team_cta_link_url", "testimonials_intro_title", "testimonials_intro_description", "faq_title", "faq_description", "blog_teaser_title", "blog_teaser_description", "registration_intro_title", "registration_intro_description", "contact_title", "contact_description"
  )
  SELECT language.locale, legacy.id,
    CASE WHEN btrim(COALESCE(localized."clinic_partners_hero_title", legacy."clinic_partners_hero_title", '')) <> ''
         THEN 'published' ELSE 'draft' END::"enum_partner_landing_status",
    COALESCE(localized."clinic_partners_seo_title", legacy."clinic_partners_seo_title"), COALESCE(localized."clinic_partners_seo_description", legacy."clinic_partners_seo_description"), COALESCE(localized."clinic_partners_hero_title", legacy."clinic_partners_hero_title"), COALESCE(localized."clinic_partners_hero_description", legacy."clinic_partners_hero_description"), localized."clinic_partners_hero_image_alt", COALESCE(localized."clinic_partners_features_title", legacy."clinic_partners_features_title"), COALESCE(localized."clinic_partners_features_description", legacy."clinic_partners_features_description"), COALESCE(localized."clinic_partners_process_title", legacy."clinic_partners_process_title"), COALESCE(localized."clinic_partners_process_subtitle", legacy."clinic_partners_process_subtitle"), COALESCE(localized."clinic_partners_categories_intro_title", legacy."clinic_partners_categories_intro_title"), COALESCE(localized."clinic_partners_categories_intro_description", legacy."clinic_partners_categories_intro_description"), COALESCE(localized."clinic_partners_cta_title", legacy."clinic_partners_cta_title"), COALESCE(localized."clinic_partners_cta_button_text", legacy."clinic_partners_cta_button_text"), COALESCE(localized."clinic_partners_cta_link_url", legacy."clinic_partners_cta_link_url"), COALESCE(localized."clinic_partners_team_intro_title", legacy."clinic_partners_team_intro_title"), COALESCE(localized."clinic_partners_team_intro_description", legacy."clinic_partners_team_intro_description"), COALESCE(localized."clinic_partners_team_cta_button_text", legacy."clinic_partners_team_cta_button_text"), COALESCE(localized."clinic_partners_team_cta_link_url", legacy."clinic_partners_team_cta_link_url"), COALESCE(localized."clinic_partners_testimonials_intro_title", legacy."clinic_partners_testimonials_intro_title"), COALESCE(localized."clinic_partners_testimonials_intro_description", legacy."clinic_partners_testimonials_intro_description"), COALESCE(localized."clinic_partners_faq_title", legacy."clinic_partners_faq_title"), COALESCE(localized."clinic_partners_faq_description", legacy."clinic_partners_faq_description"), COALESCE(localized."clinic_partners_blog_teaser_title", legacy."clinic_partners_blog_teaser_title"), COALESCE(localized."clinic_partners_blog_teaser_description", legacy."clinic_partners_blog_teaser_description"), COALESCE(localized."clinic_partners_registration_intro_title", legacy."clinic_partners_registration_intro_title"), COALESCE(localized."clinic_partners_registration_intro_description", legacy."clinic_partners_registration_intro_description"), COALESCE(localized."clinic_partners_contact_title", legacy."clinic_partners_contact_title"), COALESCE(localized."clinic_partners_contact_description", legacy."clinic_partners_contact_description")
  FROM "landing_pages" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "partner_landing_features_items" ("_order", "_parent_id", "id", "icon")
  SELECT legacy."_order", legacy."_parent_id", legacy."id", legacy."icon"::text::"enum_partner_landing_features_items_icon"
  FROM "landing_pages_clinic_partners_features_items" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "partner_landing_features_items_locales" ("_locale", "_parent_id", "title", "subtitle", "description")
  SELECT language.locale, legacy.id, COALESCE(localized."title", legacy."title"), COALESCE(localized."subtitle", legacy."subtitle"), COALESCE(localized."description", legacy."description")
  FROM "landing_pages_clinic_partners_features_items" AS legacy
  JOIN "partner_landing_features_items" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_clinic_partners_features_items_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "partner_landing_process_steps" ("_order", "_parent_id", "id", "step", "image_id")
  SELECT legacy."_order", legacy."_parent_id", legacy."id", legacy."step", legacy."image_id"
  FROM "landing_pages_clinic_partners_process_steps" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "partner_landing_process_steps_locales" ("_locale", "_parent_id", "title", "description", "image_alt")
  SELECT language.locale, legacy.id, COALESCE(localized."title", legacy."title"), COALESCE(localized."description", legacy."description"), localized."image_alt"
  FROM "landing_pages_clinic_partners_process_steps" AS legacy
  JOIN "partner_landing_process_steps" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_clinic_partners_process_steps_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "partner_landing_team" ("_order", "_parent_id", "id", "name", "image_id", "is_photo", "photo_display", "socials_meta", "socials_x", "socials_instagram", "socials_linkedin", "socials_github")
  SELECT legacy."_order", legacy."_parent_id", legacy."id", legacy."name", legacy."image_id", legacy."is_photo", legacy."photo_display"::text::"enum_partner_landing_team_photo_display", legacy."socials_meta", legacy."socials_x", legacy."socials_instagram", legacy."socials_linkedin", legacy."socials_github"
  FROM "landing_pages_clinic_partners_team" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "partner_landing_team_locales" ("_locale", "_parent_id", "role", "image_alt")
  SELECT language.locale, legacy.id, COALESCE(localized."role", legacy."role"), localized."image_alt"
  FROM "landing_pages_clinic_partners_team" AS legacy
  JOIN "partner_landing_team" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_clinic_partners_team_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "partner_landing_testimonials" ("_order", "_parent_id", "id", "author", "image_id")
  SELECT legacy."_order", legacy."_parent_id", legacy."id", legacy."author", legacy."image_id"
  FROM "landing_pages_clinic_partners_testimonials" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "partner_landing_testimonials_locales" ("_locale", "_parent_id", "quote", "role", "image_alt")
  SELECT language.locale, legacy.id, COALESCE(localized."quote", legacy."quote"), COALESCE(localized."role", legacy."role"), localized."image_alt"
  FROM "landing_pages_clinic_partners_testimonials" AS legacy
  JOIN "partner_landing_testimonials" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_clinic_partners_testimonials_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  INSERT INTO "partner_landing_faq_items" ("_order", "_parent_id", "id")
  SELECT legacy."_order", legacy."_parent_id", legacy."id"
  FROM "landing_pages_clinic_partners_faq_items" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy."_parent_id"
  ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "partner_landing_faq_items_locales" ("_locale", "_parent_id", "question", "answer")
  SELECT language.locale, legacy.id, COALESCE(localized."question", legacy."question"), COALESCE(localized."answer", legacy."answer")
  FROM "landing_pages_clinic_partners_faq_items" AS legacy
  JOIN "partner_landing_faq_items" AS target ON target.id = legacy.id
  CROSS JOIN (VALUES ('de'::"_locales"), ('en'::"_locales")) AS language(locale)
  LEFT JOIN "landing_pages_clinic_partners_faq_items_locales" AS localized
    ON localized."_parent_id" = legacy.id AND localized."_locale" = language.locale
  ON CONFLICT ("_locale", "_parent_id") DO NOTHING;

  SELECT setval(pg_get_serial_sequence('partner_landing', 'id'), MAX(id))
  FROM "partner_landing"
  HAVING MAX(id) IS NOT NULL;

  INSERT INTO "partner_landing_rels" ("order", "parent_id", "path", "pages_id", "posts_id")
  SELECT legacy."order", legacy.parent_id, substr(legacy.path, char_length('clinicPartners.') + 1),
    legacy.pages_id, legacy.posts_id
  FROM "landing_pages_rels" AS legacy
  JOIN "partner_landing" AS target ON target.id = legacy.parent_id
  WHERE legacy.path LIKE 'clinicPartners.%'
    AND NOT EXISTS (
      SELECT 1 FROM "partner_landing_rels" AS existing
      WHERE existing.parent_id = legacy.parent_id
        AND existing.path = substr(legacy.path, char_length('clinicPartners.') + 1)
        AND existing."order" IS NOT DISTINCT FROM legacy."order"
        AND existing.pages_id IS NOT DISTINCT FROM legacy.pages_id
        AND existing.posts_id IS NOT DISTINCT FROM legacy.posts_id
    );
  `)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DO $$
   BEGIN
     IF EXISTS (SELECT 1 FROM "about_landing")
       OR EXISTS (SELECT 1 FROM "partner_landing")
       OR EXISTS (SELECT 1 FROM "_about_landing_v")
       OR EXISTS (SELECT 1 FROM "_partner_landing_v") THEN
       RAISE EXCEPTION 'Cannot remove editorial publication while landing data exists. Roll back the application and keep the expanded schema.';
     END IF;
   END $$;
   DROP TABLE "about_landing_why_items" CASCADE;
  DROP TABLE "about_landing_why_items_locales" CASCADE;
  DROP TABLE "about_landing_team" CASCADE;
  DROP TABLE "about_landing_team_locales" CASCADE;
  DROP TABLE "about_landing_transparency_items" CASCADE;
  DROP TABLE "about_landing_transparency_items_locales" CASCADE;
  DROP TABLE "about_landing" CASCADE;
  DROP TABLE "about_landing_locales" CASCADE;
  DROP TABLE "_about_landing_v_version_why_items" CASCADE;
  DROP TABLE "_about_landing_v_version_why_items_locales" CASCADE;
  DROP TABLE "_about_landing_v_version_team" CASCADE;
  DROP TABLE "_about_landing_v_version_team_locales" CASCADE;
  DROP TABLE "_about_landing_v_version_transparency_items" CASCADE;
  DROP TABLE "_about_landing_v_version_transparency_items_locales" CASCADE;
  DROP TABLE "_about_landing_v" CASCADE;
  DROP TABLE "_about_landing_v_locales" CASCADE;
  DROP TABLE "partner_landing_features_items" CASCADE;
  DROP TABLE "partner_landing_features_items_locales" CASCADE;
  DROP TABLE "partner_landing_process_steps" CASCADE;
  DROP TABLE "partner_landing_process_steps_locales" CASCADE;
  DROP TABLE "partner_landing_team" CASCADE;
  DROP TABLE "partner_landing_team_locales" CASCADE;
  DROP TABLE "partner_landing_testimonials" CASCADE;
  DROP TABLE "partner_landing_testimonials_locales" CASCADE;
  DROP TABLE "partner_landing_faq_items" CASCADE;
  DROP TABLE "partner_landing_faq_items_locales" CASCADE;
  DROP TABLE "partner_landing" CASCADE;
  DROP TABLE "partner_landing_locales" CASCADE;
  DROP TABLE "partner_landing_rels" CASCADE;
  DROP TABLE "_partner_landing_v_version_features_items" CASCADE;
  DROP TABLE "_partner_landing_v_version_features_items_locales" CASCADE;
  DROP TABLE "_partner_landing_v_version_process_steps" CASCADE;
  DROP TABLE "_partner_landing_v_version_process_steps_locales" CASCADE;
  DROP TABLE "_partner_landing_v_version_team" CASCADE;
  DROP TABLE "_partner_landing_v_version_team_locales" CASCADE;
  DROP TABLE "_partner_landing_v_version_testimonials" CASCADE;
  DROP TABLE "_partner_landing_v_version_testimonials_locales" CASCADE;
  DROP TABLE "_partner_landing_v_version_faq_items" CASCADE;
  DROP TABLE "_partner_landing_v_version_faq_items_locales" CASCADE;
  DROP TABLE "_partner_landing_v" CASCADE;
  DROP TABLE "_partner_landing_v_locales" CASCADE;
  DROP TABLE "_partner_landing_v_rels" CASCADE;
  DROP TYPE "public"."enum_about_landing_status";
  DROP TYPE "public"."enum__about_landing_v_published_locale";
  DROP TYPE "public"."enum__about_landing_v_version_status";
  DROP TYPE "public"."enum_partner_landing_features_items_icon";
  DROP TYPE "public"."enum_partner_landing_team_photo_display";
  DROP TYPE "public"."enum_partner_landing_cta_link_type";
  DROP TYPE "public"."enum_partner_landing_team_cta_link_type";
  DROP TYPE "public"."enum_partner_landing_status";
  DROP TYPE "public"."enum__partner_landing_v_version_features_items_icon";
  DROP TYPE "public"."enum__partner_landing_v_version_team_photo_display";
  DROP TYPE "public"."enum__partner_landing_v_version_cta_link_type";
  DROP TYPE "public"."enum__partner_landing_v_version_team_cta_link_type";
  DROP TYPE "public"."enum__partner_landing_v_published_locale";
  DROP TYPE "public"."enum__partner_landing_v_version_status";`)
}
