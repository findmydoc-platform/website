import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migrationPath = new URL('../../../src/migrations/20260730_205420_clinic_profile_drafts.ts', import.meta.url)
const migration = readFileSync(migrationPath, 'utf8')

describe('clinic profile drafts migration', () => {
  it('adds persistent revisions and one active draft per clinic without creating draft rows', () => {
    expect(migration).toContain('CREATE TABLE "clinic_profile_drafts"')
    expect(migration).toContain('ALTER TABLE "clinics" ADD COLUMN "profile_revision" numeric DEFAULT 0')
    expect(migration).toContain('CREATE UNIQUE INDEX "clinic_idx"')
    expect(migration).not.toMatch(/INSERT INTO "clinic_profile_drafts"/u)
  })

  it('does not write clinic coordinates or audit and event history in forward SQL', () => {
    const upSource = migration.split('export async function down')[0] ?? migration
    const sql = upSource
      .replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'/gu, ' ')
      .replace(/"(\w+)"/gu, '$1')
      .replace(/\s+/gu, ' ')
    const coordinateWrites = sql
      .split(';')
      .filter(
        (statement) =>
          /\b(?:CREATE TABLE|ALTER TABLE|INSERT INTO|UPDATE) (?:IF (?:NOT )?EXISTS )?(?:ONLY )?(?:public *\. *)?(?:clinics|clinic_profile_drafts)\b/iu.test(
            statement,
          ) && /\bcoordinates\b/iu.test(statement),
      )
    const historyTargets = Array.from(
      sql.matchAll(
        /\b(?:CREATE TABLE|INSERT INTO|UPDATE|DELETE FROM) (?:IF NOT EXISTS )?(?:ONLY )?(?:public *\. *)?(\w+)/giu,
      ),
      ([, table = '']) => table,
    )

    expect(coordinateWrites).toEqual([])
    expect(historyTargets.filter((table) => /(?:^|_)audit(?:_|$)/iu.test(table))).toEqual([])
    expect(historyTargets.filter((table) => /(?:^|_)events?(?:_|$)/iu.test(table))).toEqual([])
  })

  it('removes the locked-document relationship before dropping the draft table', () => {
    expect(migration.indexOf('DROP CONSTRAINT "payload_locked_documents_rels_clinic_profile_drafts_fk"')).toBeLessThan(
      migration.indexOf('DROP TABLE "clinic_profile_drafts" CASCADE'),
    )
  })
})
