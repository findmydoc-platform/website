import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { drizzle, type NodePgClient } from '@payloadcms/db-postgres/drizzle/node-postgres'
import { describe, expect, it } from 'vitest'

import { backfillEditorialLandingPublication } from '@/migrations/20261128_205318_independent_editorial_landing_publication'
import { deriveDatabaseConfig } from '../../../scripts/test-database-harness.mjs'

describe('editorial landing publication migration', () => {
  it('keeps customized legacy German content live and preserves the English original and array identity', async () => {
    const { connectionString } = deriveDatabaseConfig(process.env.DATABASE_URI)
    const client = new Client({ connectionString })
    await client.connect()
    const db = drizzle(client as unknown as NodePgClient)
    const german = 'Synthetischer angepasster Titel 172'
    const english = 'Synthetic original English title 193'
    const germanPartner = 'Synthetischer Partnertitel 873'
    const itemId = randomUUID()

    try {
      await client.query('BEGIN')
      const media = await client.query<{ id: number }>(
        'INSERT INTO platform_content_media (alt, storage_path) VALUES ($1, $2) RETURNING id',
        ['Synthetic editorial image 363', `fixtures/${itemId}.webp`],
      )
      const legacy = await client.query<{ id: number }>(
        `INSERT INTO landing_pages (
          about_hero_title, clinic_partners_hero_title, home_hero_image_id,
          home_features_background_image_id, clinic_partners_hero_image_id, about_hero_image_id
        ) VALUES ($1, $2, $3, $3, $3, $3) RETURNING id`,
        [german, germanPartner, media.rows[0]!.id],
      )
      const id = legacy.rows[0]!.id
      await client.query(
        "INSERT INTO landing_pages_locales (_locale, _parent_id, about_hero_title, clinic_partners_hero_title) VALUES ('en', $1, $2, '')",
        [id, english],
      )
      await client.query(
        'INSERT INTO landing_pages_about_why_items (_order, _parent_id, id, text) VALUES (1, $1, $2, $3)',
        [id, itemId, 'Synthetischer Listeneintrag 357'],
      )
      await client.query(
        "INSERT INTO landing_pages_about_why_items_locales (_locale, _parent_id, text) VALUES ('en', $1, $2)",
        [itemId, 'Synthetic English list entry 621'],
      )

      await backfillEditorialLandingPublication(
        db as unknown as Parameters<typeof backfillEditorialLandingPublication>[0],
      )

      expect(await client.query('SELECT hero_image_id FROM about_landing WHERE id = $1', [id])).toMatchObject({
        rows: [{ hero_image_id: media.rows[0]!.id }],
      })
      expect(
        (
          await client.query(
            'SELECT _locale, _status, hero_title FROM about_landing_locales WHERE _parent_id = $1 ORDER BY _locale',
            [id],
          )
        ).rows,
      ).toEqual([
        { _locale: 'en', _status: 'published', hero_title: english },
        { _locale: 'de', _status: 'published', hero_title: german },
      ])
      expect(
        (
          await client.query(
            'SELECT _locale, _status, hero_title FROM partner_landing_locales WHERE _parent_id = $1 ORDER BY _locale',
            [id],
          )
        ).rows,
      ).toEqual([
        { _locale: 'en', _status: 'draft', hero_title: '' },
        { _locale: 'de', _status: 'published', hero_title: germanPartner },
      ])
      expect(
        (
          await client.query(
            `SELECT item.id, l._locale, l.text FROM about_landing_why_items AS item
             JOIN about_landing_why_items_locales AS l ON l._parent_id = item.id
             WHERE item._parent_id = $1 ORDER BY l._locale`,
            [id],
          )
        ).rows,
      ).toEqual([
        { id: itemId, _locale: 'en', text: 'Synthetic English list entry 621' },
        { id: itemId, _locale: 'de', text: 'Synthetischer Listeneintrag 357' },
      ])
    } finally {
      await client.query('ROLLBACK')
      await client.end()
    }
  })
})
