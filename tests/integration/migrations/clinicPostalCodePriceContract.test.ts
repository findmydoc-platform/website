import { Client } from 'pg'
import { describe, expect, it, vi } from 'vitest'

import { down, up } from '@/migrations/20260730_121845_clinic_postal_code_price_contract'
import {
  down as downRecalculatedPrices,
  up as upRecalculatedPrices,
} from '@/migrations/20260730_213353_recalculate_normalized_treatment_prices'

type SqlChunk = {
  queryChunks?: unknown[]
  value?: unknown
}

const extractSql = (chunk: unknown): string => {
  if (typeof chunk === 'string') return chunk
  if (Array.isArray(chunk)) return chunk.map(extractSql).join('')
  if (!chunk || typeof chunk !== 'object') return ''

  const sqlChunk = chunk as SqlChunk
  if (Array.isArray(sqlChunk.value)) return sqlChunk.value.map(extractSql).join('')
  if (Array.isArray(sqlChunk.queryChunks)) return sqlChunk.queryChunks.map(extractSql).join('')

  return ''
}

describe('clinics and clinictreatments postal code and EUR price migration', () => {
  it('casts numeric postal codes directly and normalizes every legacy price to cents', async () => {
    const execute = vi.fn().mockResolvedValue(undefined)

    await up({
      db: { execute },
      payload: {},
      req: {},
    } as never)

    expect(execute).toHaveBeenCalledTimes(1)
    const sqlText = extractSql(execute.mock.calls[0]?.[0])

    expect(sqlText).toContain('USING "address_zip_code"::text')
    expect(sqlText).toContain('ROUND(GREATEST("price", 0), 2)')
    expect(sqlText).toContain('"price" < 0')
    expect(sqlText).toContain('"price" <> ROUND("price", 2)')
    expect(sqlText).toContain('AVG("clinictreatments"."price")')
    expect(sqlText).toContain('"clinictreatments"."active" = true')
  })

  it('migrates legacy postal codes and EUR prices in PostgreSQL', async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URI })
    await client.connect()

    try {
      await client.query('BEGIN')
      await client.query('CREATE TEMP TABLE clinics (id integer, address_zip_code numeric)')
      await client.query(
        'CREATE TEMP TABLE treatments (id integer, average_price numeric, updated_at timestamptz DEFAULT now())',
      )
      await client.query(
        'CREATE TEMP TABLE clinictreatments (id integer, price numeric, treatment_id integer, active boolean)',
      )
      await client.query(`INSERT INTO clinics (id, address_zip_code) VALUES (1, 6420), (2, NULL)`)
      await client.query(`
        INSERT INTO treatments (id, average_price)
        VALUES (10, 99), (11, 99), (12, 0), (13, 12.34), (14, NULL), (15, 99)
      `)
      await client.query(`
        INSERT INTO clinictreatments (id, price, treatment_id, active)
        VALUES
          (1, 12.345, 10, true),
          (2, 12.344, 10, true),
          (3, -1.25, 11, true),
          (4, 0, 12, true),
          (5, 12.34, 13, true),
          (6, NULL, 14, true),
          (7, 99, 15, false)
      `)

      await up({
        db: {
          execute: (statement: unknown) => client.query(extractSql(statement)),
        },
        payload: {},
        req: {},
      } as never)

      const postalCodesSql = 'SELECT id, address_zip_code FROM clinics ORDER BY id'
      const pricesSql = 'SELECT id, price FROM clinictreatments ORDER BY id'
      const postalCodes = await client.query<{
        address_zip_code: string | null
        id: number
      }>(postalCodesSql)
      expect(postalCodes.rows).toEqual([
        { address_zip_code: '6420', id: 1 },
        { address_zip_code: null, id: 2 },
      ])

      const prices = await client.query<{ id: number; price: string | null }>(pricesSql)
      expect(prices.rows.map(({ id, price }) => ({ id, price: price === null ? null : Number(price) }))).toEqual([
        { id: 1, price: 12.35 },
        { id: 2, price: 12.34 },
        { id: 3, price: 0 },
        { id: 4, price: 0 },
        { id: 5, price: 12.34 },
        { id: 6, price: null },
        { id: 7, price: 99 },
      ])

      await upRecalculatedPrices({
        db: {
          execute: (statement: unknown) => client.query(extractSql(statement)),
        },
        payload: {},
        req: {},
      } as never)

      expect((await client.query(postalCodesSql)).rows).toEqual(postalCodes.rows)
      expect((await client.query(pricesSql)).rows).toEqual(prices.rows)

      const averages = await client.query<{ average_price: string | null; id: number }>(
        'SELECT id, average_price FROM treatments ORDER BY id',
      )
      expect(
        averages.rows.map(({ average_price, id }) => ({
          averagePrice: average_price === null ? null : Number(average_price),
          id,
        })),
      ).toEqual([
        { averagePrice: 12.345, id: 10 },
        { averagePrice: 0, id: 11 },
        { averagePrice: 0, id: 12 },
        { averagePrice: 12.34, id: 13 },
        { averagePrice: null, id: 14 },
        { averagePrice: null, id: 15 },
      ])
    } finally {
      await client.query('ROLLBACK').catch(() => undefined)
      await client.end()
    }
  })

  it('blocks the lossy rollback', async () => {
    await expect(down({} as never)).rejects.toThrow('forward-only')
    await expect(downRecalculatedPrices({} as never)).rejects.toThrow('forward-only')
  })
})
