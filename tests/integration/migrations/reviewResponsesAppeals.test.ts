import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const migrationPath = resolve(process.cwd(), 'src/migrations/20260729_235647_review_responses_and_appeals.ts')
const migrationSource = readFileSync(migrationPath, 'utf8')

describe('reviewResponses and reviewAppeals migration', () => {
  it('creates one-to-one workflow tables and their native version tables', () => {
    expect(migrationSource).toContain('CREATE TABLE "review_responses"')
    expect(migrationSource).toContain('CREATE TABLE "_review_responses_v"')
    expect(migrationSource).toContain('CREATE TABLE "review_appeals"')
    expect(migrationSource).toContain('CREATE TABLE "_review_appeals_v"')
    expect(migrationSource).toContain('CREATE UNIQUE INDEX "review_responses_review_idx"')
    expect(migrationSource).toContain('CREATE UNIQUE INDEX "review_appeals_review_idx"')
  })

  it('defines cascading staff foreign keys in the current and version relation tables', () => {
    const relationTables = [
      'review_responses_rels',
      '_review_responses_v_rels',
      'review_appeals_rels',
      '_review_appeals_v_rels',
    ]
    const staffTables = ['platform_staff', 'clinic_staff']
    const actorForeignKeys = migrationSource
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.includes('_rels_') && /_(?:platform|clinic)_staff_fk"/u.test(line))

    const expectedForeignKeys = relationTables.flatMap((relationTable) =>
      staffTables.map(
        (staffTable) =>
          `ALTER TABLE "${relationTable}" ADD CONSTRAINT "${relationTable}_${staffTable}_fk" FOREIGN KEY ("${staffTable}_id") REFERENCES "public"."${staffTable}"("id") ON DELETE cascade ON UPDATE no action;`,
      ),
    )
    expect(actorForeignKeys.sort()).toEqual(expectedForeignKeys.sort())
  })

  it('keeps the migration additive for existing review and clinic data', () => {
    const upSource = migrationSource.split('export async function down')[0] ?? migrationSource
    expect(upSource).not.toContain('DROP TABLE "reviews"')
    expect(upSource).not.toContain('ALTER TABLE "reviews" DROP')
    expect(upSource).not.toContain('UPDATE "reviews"')
    expect(upSource).not.toContain('UPDATE "clinics"')
  })
})
