import { describe, expect, it } from 'vitest'
import type { SchemaItem } from '@shared/types'
import {
  extractTableReferences,
  getStatementAtOffset,
  needsIdentifierQuoting,
  quoteIfNeeded,
  resolveSqlCompletions
} from '@renderer/utils/sqlCompletion'

const SAMPLE_SCHEMAS: SchemaItem[] = [
  {
    name: 'public',
    tables: [
      {
        schema: 'public',
        name: 'user',
        type: 'table',
        columns: [
          { name: 'name', dataType: 'character varying' },
          { name: 'surname', dataType: 'character varying' },
          { name: 'email', dataType: 'character varying' },
          { name: 'hash_password', dataType: 'character varying' },
          { name: 'created_at', dataType: 'timestamp without time zone' },
          { name: 'updated_at', dataType: 'timestamp without time zone' },
          { name: 'uuid', dataType: 'uuid', isPrimaryKey: true }
        ]
      },
      {
        schema: 'public',
        name: 'orders',
        type: 'table',
        columns: [
          { name: 'id', dataType: 'integer', isPrimaryKey: true },
          { name: 'user_id', dataType: 'uuid' },
          { name: 'total_amount', dataType: 'numeric' },
          { name: 'status', dataType: 'text' }
        ]
      }
    ]
  }
]

describe('sqlCompletion helpers', () => {
  it('quotes only reserved or special identifiers', () => {
    expect(needsIdentifierQuoting('user', 'postgres')).toBe(true)
    expect(quoteIfNeeded('user', 'postgres')).toBe('"user"')
    expect(quoteIfNeeded('user', 'mysql')).toBe('`user`')
    expect(quoteIfNeeded('name', 'postgres')).toBe('name')
    expect(quoteIfNeeded('surname', 'postgres')).toBe('surname')
    expect(quoteIfNeeded('email', 'postgres')).toBe('email')
    expect(quoteIfNeeded('uuid', 'postgres')).toBe('uuid')
    expect(quoteIfNeeded('order items', 'postgres')).toBe('"order items"')
  })

  it('extracts enclosing statement across semicolons ignoring strings and comments', () => {
    const sql = `SELECT ';nope' FROM orders o;\nSELECT u.n FROM public.user u; -- ; tail\nSELECT * FROM orders;`
    const pos = sql.indexOf('u.n') + 3
    expect(getStatementAtOffset(sql, pos).trim()).toBe('SELECT u.n FROM public.user u')
  })

  it('extracts aliases including reserved table names and JOINs', () => {
    const parsed = extractTableReferences(
      'SELECT o.id FROM public.user u LEFT JOIN public.orders o ON o.user_id = u.uuid WHERE u.email IS NOT NULL'
    )
    expect(parsed.aliasMap.get('u')).toEqual({ schema: 'public', table: 'user' })
    expect(parsed.aliasMap.get('o')).toEqual({ schema: 'public', table: 'orders' })
  })

  it('does not mistake WHERE or ON as an alias', () => {
    const parsed = extractTableReferences('SELECT * FROM public.user WHERE email = 1')
    expect(parsed.aliasMap.size).toBe(0)
    expect(parsed.refs).toEqual([{ schema: 'public', table: 'user', alias: undefined }])
  })
})

describe('resolveSqlCompletions', () => {
  it('completes columns for alias on reserved table public.user u', () => {
    const doc = 'SELECT u. FROM public.user u'
    const pos = doc.indexOf('u.') + 2
    const res = resolveSqlCompletions(doc, pos, SAMPLE_SCHEMAS, 'postgres')
    expect(res).not.toBeNull()
    const labels = res!.options.map((o) => o.label)
    expect(labels).toEqual(
      expect.arrayContaining(['name', 'surname', 'email', 'hash_password', 'uuid'])
    )
    const uuidOpt = res!.options.find((o) => o.label === 'uuid')
    expect(uuidOpt?.detail).toContain('PK')
    expect(uuidOpt?.apply).toBe('uuid')
  })

  it('completes u.n prefix with proper replacement span', () => {
    const doc = 'SELECT u.n FROM public.user u'
    const pos = doc.indexOf('u.n') + 3
    const res = resolveSqlCompletions(doc, pos, SAMPLE_SCHEMAS, 'postgres')
    expect(res).not.toBeNull()
    expect(res!.from).toBe(pos - 1)
    expect(res!.options.some((o) => o.label === 'name')).toBe(true)
  })

  it('resolves aliases with AS and quoted reserved names', () => {
    const doc1 = 'SELECT u.n FROM "user" AS u'
    const res1 = resolveSqlCompletions(doc1, doc1.indexOf('u.n') + 3, SAMPLE_SCHEMAS, 'postgres')
    expect(res1?.options.map((o) => o.label)).toContain('name')

    const doc2 = 'SELECT u.n FROM user u'
    const res2 = resolveSqlCompletions(doc2, doc2.indexOf('u.n') + 3, SAMPLE_SCHEMAS, 'postgres')
    expect(res2?.options.map((o) => o.label)).toContain('surname')
  })

  it('resolves alias after WHERE clause', () => {
    const doc = 'SELECT * FROM public.user u WHERE u.su'
    const res = resolveSqlCompletions(doc, doc.length, SAMPLE_SCHEMAS, 'postgres')
    expect(res).not.toBeNull()
    expect(res!.from).toBe(doc.length - 2)
    expect(res!.options.map((o) => o.label)).toContain('surname')
  })

  it('resolves distinct aliases across JOIN', () => {
    const doc = 'SELECT o. FROM public.user u JOIN public.orders o ON o.user_id = u.uuid'
    const oPos = doc.indexOf('o.') + 2
    const uPos = doc.indexOf('u.uuid') + 2

    const oRes = resolveSqlCompletions(doc, oPos, SAMPLE_SCHEMAS, 'postgres')
    expect(oRes?.options.map((o) => o.label)).toContain('total_amount')
    expect(oRes?.options.map((o) => o.label)).not.toContain('surname')

    const uRes = resolveSqlCompletions(doc, uPos, SAMPLE_SCHEMAS, 'postgres')
    expect(uRes?.options.map((o) => o.label)).toContain('surname')
    expect(uRes?.options.map((o) => o.label)).not.toContain('total_amount')
  })

  it('completes direct table.col, schema.table.col, and schema. -> quoted reserved table', () => {
    const direct = 'SELECT user.n'
    const directRes = resolveSqlCompletions(direct, direct.length, SAMPLE_SCHEMAS, 'postgres')
    expect(directRes?.options.map((o) => o.label)).toContain('name')

    const full = 'SELECT public.user.n'
    const fullRes = resolveSqlCompletions(full, full.length, SAMPLE_SCHEMAS, 'postgres')
    expect(fullRes?.options.map((o) => o.label)).toContain('name')

    const schemaDot = 'SELECT * FROM public.'
    const schemaRes = resolveSqlCompletions(
      schemaDot,
      schemaDot.length,
      SAMPLE_SCHEMAS,
      'postgres'
    )
    const userTable = schemaRes?.options.find((o) => o.label === 'user')
    expect(userTable).toBeDefined()
    expect(userTable?.apply).toBe('"user"')
    expect(schemaRes?.options.find((o) => o.label === 'orders')?.apply).toBe('orders')
  })
})
