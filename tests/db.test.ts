import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectionManager, type SecretBox } from '../src/main/db/connectionManager'
import { DEMO_CONNECTION_ID, ensureDemoDatabase } from '../src/main/db/demoSeed'
import {
  isEditableSelectSql,
  isMutatingSql,
  serializeCellValue,
  serializeRows
} from '../src/main/db/driver'
import {
  buildMutationQuery,
  buildSelectQuery,
  buildTableRef,
  formatSqlLiteral,
  previewMutations,
  quoteIdent
} from '../src/main/db/sqlBuilder'
import { SqliteDriver } from '../src/main/db/sqliteDriver'

describe('sqlBuilder', () => {
  it('quotes identifiers per dialect and escapes embedded quotes', () => {
    expect(quoteIdent('brand_palettes', 'postgres')).toBe('"brand_palettes"')
    expect(quoteIdent('weird"name', 'postgres')).toBe('"weird""name"')
    expect(quoteIdent('weird"name', 'sqlite')).toBe('"weird""name"')
    expect(quoteIdent('weird`name', 'mysql')).toBe('`weird``name`')
  })

  it('builds table references properly per dialect', () => {
    expect(buildTableRef('main', 'products', 'sqlite')).toBe('"products"')
    expect(buildTableRef('', 'products', 'sqlite')).toBe('"products"')
    expect(buildTableRef('public', 'users', 'postgres')).toBe('"public"."users"')
    expect(buildTableRef('shop', 'orders', 'mysql')).toBe('`shop`.`orders`')
  })

  it('builds SELECT queries with sorting, WHERE, pagination, and countSql', () => {
    const pg = buildSelectQuery(
      {
        connectionId: 'c1',
        schema: 'public',
        table: 'items',
        limit: 25,
        offset: 50,
        sortColumn: 'price',
        sortDir: 'DESC',
        whereClause: '  price > 10 ; '
      },
      'postgres'
    )
    expect(pg.sql).toBe(
      'SELECT * FROM "public"."items" WHERE price > 10 ORDER BY "price" DESC LIMIT 25 OFFSET 50'
    )
    expect(pg.countSql).toBe('SELECT COUNT(*) AS total FROM "public"."items" WHERE price > 10')

    const sqlite = buildSelectQuery(
      {
        connectionId: 'c2',
        schema: 'main',
        table: 'brand_palettes',
        limit: 10,
        offset: 0,
        sortColumn: 'id',
        sortDir: 'INVALID' as 'ASC'
      },
      'sqlite'
    )
    expect(sqlite.sql).toBe(
      'SELECT * FROM "brand_palettes" ORDER BY "id" ASC LIMIT 10 OFFSET 0'
    )
    expect(sqlite.countSql).toBe('SELECT COUNT(*) AS total FROM "brand_palettes"')
  })

  it('formats SQL literals safely per dialect', () => {
    expect(formatSqlLiteral(null, 'postgres')).toBe('NULL')
    expect(formatSqlLiteral(true, 'postgres')).toBe('TRUE')
    expect(formatSqlLiteral(true, 'sqlite')).toBe('1')
    expect(formatSqlLiteral(false, 'mysql')).toBe('FALSE')
    expect(formatSqlLiteral("O'Brien", 'postgres')).toBe("'O''Brien'")
    expect(formatSqlLiteral("a\\b'c", 'mysql')).toBe("'a\\\\b''c'")
    expect(formatSqlLiteral(new Uint8Array([0x0a, 0xff]), 'postgres')).toBe("'\\x0aff'::bytea")
    expect(formatSqlLiteral(new Uint8Array([0x0a, 0xff]), 'sqlite')).toBe("X'0aff'")
  })

  it('builds INSERT, UPDATE, DELETE mutations with dialect placeholders and null PKs', () => {
    const pgInsert = buildMutationQuery(
      { type: 'insert', values: { name: "Aura's", active: true } },
      'public',
      'themes',
      'postgres'
    )
    expect(pgInsert.sql).toBe('INSERT INTO "public"."themes" ("name", "active") VALUES ($1, $2)')
    expect(pgInsert.params).toEqual(["Aura's", true])
    expect(pgInsert.previewSql).toBe(
      `INSERT INTO "public"."themes" ("name", "active") VALUES ('Aura''s', TRUE)`
    )

    const mysqlUpdate = buildMutationQuery(
      {
        type: 'update',
        primaryKeyValues: { id: 7, tenant: null },
        changes: { color: '#6366F1' }
      },
      'app',
      'palettes',
      'mysql'
    )
    expect(mysqlUpdate.sql).toBe(
      'UPDATE `app`.`palettes` SET `color` = ? WHERE `id` = ? AND `tenant` IS NULL'
    )
    expect(mysqlUpdate.params).toEqual(['#6366F1', 7])
    expect(mysqlUpdate.previewSql).toBe(
      "UPDATE `app`.`palettes` SET `color` = '#6366F1' WHERE `id` = 7 AND `tenant` IS NULL"
    )

    const sqliteDelete = buildMutationQuery(
      { type: 'delete', primaryKeyValues: { id: 3 } },
      'main',
      'products',
      'sqlite'
    )
    expect(sqliteDelete.sql).toBe('DELETE FROM "products" WHERE "id" = ?')
    expect(sqliteDelete.params).toEqual([3])
    expect(sqliteDelete.previewSql).toBe('DELETE FROM "products" WHERE "id" = 3')

    const previews = previewMutations(
      [
        { type: 'update', primaryKeyValues: { id: 1 }, changes: { swatch_hex: '#10B981' } },
        { type: 'delete', primaryKeyValues: { id: 2 } }
      ],
      'main',
      'products',
      'sqlite'
    )
    expect(previews).toEqual([
      `UPDATE "products" SET "swatch_hex" = '#10B981' WHERE "id" = 1`,
      'DELETE FROM "products" WHERE "id" = 2'
    ])
  })

  it('throws on unsafe update/delete without primary key values', () => {
    expect(() =>
      buildMutationQuery(
        { type: 'delete', primaryKeyValues: {} },
        'public',
        'users',
        'postgres'
      )
    ).toThrow(/Primary key/)
    expect(() =>
      buildMutationQuery(
        { type: 'update', primaryKeyValues: { id: 1 }, changes: {} },
        'public',
        'users',
        'postgres'
      )
    ).toThrow(/at least one column/)
  })
})

describe('driver helpers & serialization', () => {
  it('serializes BigInt, Date, Uint8Array, Buffer, null safely', () => {
    expect(serializeCellValue(null)).toBeNull()
    expect(serializeCellValue(undefined)).toBeNull()
    expect(serializeCellValue(42n)).toBe(42)
    expect(serializeCellValue(9007199254740999n)).toBe('9007199254740999')

    const d = new Date('2026-01-02T03:04:05.000Z')
    expect(serializeCellValue(d)).toBe('2026-01-02T03:04:05.000Z')
    expect(serializeCellValue(new Date('invalid'))).toBeNull()

    expect(serializeCellValue(new Uint8Array([0xde, 0xad, 0xbe, 0xef]))).toBe('0xdeadbeef')
    const bigBytes = new Uint8Array(40).fill(0xab)
    expect(serializeCellValue(bigBytes)).toBe(`0x${'ab'.repeat(32)}... (40 bytes)`)
    expect(serializeCellValue(Buffer.from([0x01, 0x02]))).toBe('0x0102')

    const rows = serializeRows([{ id: 1n, ts: d, raw: new Uint8Array([0xff]) }])
    expect(rows).toEqual([{ id: 1, ts: '2026-01-02T03:04:05.000Z', raw: '0xff' }])
  })

  it('detects editable SELECT and mutating SQL even with comments', () => {
    expect(isEditableSelectSql('-- comment\nSELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('/* block */ WITH x AS (SELECT 1) SELECT * FROM x')).toBe(true)
    expect(isEditableSelectSql('UPDATE users SET a = 1')).toBe(false)

    expect(isMutatingSql('  -- seed\nINSERT INTO t VALUES (1)')).toBe(true)
    expect(isMutatingSql('DROP TABLE t')).toBe(true)
    expect(isMutatingSql('SELECT * FROM t')).toBe(false)
  })
})

describe('SqliteDriver + ensureDemoDatabase end-to-end', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auradb-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('seeds demo DB, reads metadata, edits/inserts/deletes, persists, and rolls back on error', async () => {
    const { filePath, connection } = await ensureDemoDatabase(tmpDir)
    expect(fs.existsSync(filePath)).toBe(true)
    expect(connection.id).toBe(DEMO_CONNECTION_ID)

    const driver = new SqliteDriver(connection)
    const connRes = await driver.connect()
    expect(connRes.ok).toBe(true)
    expect(connRes.serverVersion).toMatch(/SQLite/)

    const schemas = await driver.getSchemas()
    expect(schemas).toHaveLength(1)
    expect(schemas[0].name).toBe('main')
    const tableNames = schemas[0].tables.map((t) => t.name)
    expect(tableNames).toEqual(['brand_palettes', 'orders', 'products'])
    const paletteTable = schemas[0].tables.find((t) => t.name === 'brand_palettes')
    expect(paletteTable?.columns?.map((c) => c.name)).toContain('primary_color')
    expect(paletteTable?.columns?.find((c) => c.name === 'id')?.isPrimaryKey).toBe(true)

    const paletteCols = await driver.getColumns('main', 'brand_palettes')
    const idCol = paletteCols.find((c) => c.name === 'id')
    expect(idCol?.isPrimaryKey).toBe(true)
    expect(idCol?.isAutoIncrement).toBe(true)
    expect(paletteCols.find((c) => c.name === 'brand_name')?.nullable).toBe(false)

    const initialData = await driver.getTableData({
      connectionId: connection.id,
      schema: 'main',
      table: 'brand_palettes',
      limit: 5,
      offset: 0,
      sortColumn: 'id',
      sortDir: 'ASC'
    })
    expect(initialData.error).toBeUndefined()
    expect(initialData.editable).toBe(true)
    expect(initialData.primaryKeys).toEqual(['id'])
    expect(initialData.totalRows).toBe(8)
    expect(initialData.rows).toHaveLength(5)
    expect(initialData.rows[0].primary_color).toBe('#6366F1')

    // Update color hex, insert row, delete row
    const commitRes = await driver.commitMutations('main', 'brand_palettes', [
      {
        type: 'update',
        primaryKeyValues: { id: 1 },
        changes: { primary_color: '#14B8A6' }
      },
      {
        type: 'insert',
        values: {
          brand_name: 'Solar Flare',
          primary_color: '#F97316',
          accent_color: '#FACC15',
          is_active: 1
        }
      },
      {
        type: 'delete',
        primaryKeyValues: { id: 2 }
      }
    ])
    expect(commitRes.ok).toBe(true)
    expect(commitRes.appliedCount).toBe(3)
    expect(commitRes.executedSql).toHaveLength(3)

    // Reopen fresh driver to verify disk persistence
    await driver.disconnect()
    const reopened = new SqliteDriver({ dialect: 'sqlite', filePath })
    expect((await reopened.connect()).ok).toBe(true)

    const after = await reopened.getTableData({
      connectionId: connection.id,
      schema: 'main',
      table: 'brand_palettes',
      limit: 20,
      offset: 0,
      sortColumn: 'id',
      sortDir: 'ASC'
    })
    expect(after.totalRows).toBe(8)
    expect(after.rows.find((r) => r.id === 1)?.primary_color).toBe('#14B8A6')
    expect(after.rows.find((r) => r.id === 2)).toBeUndefined()
    expect(after.rows.find((r) => r.brand_name === 'Solar Flare')?.primary_color).toBe('#F97316')

    // Verify transaction rollback on invalid column error
    const badCommit = await reopened.commitMutations('main', 'brand_palettes', [
      {
        type: 'update',
        primaryKeyValues: { id: 1 },
        changes: { primary_color: '#000000' }
      },
      {
        type: 'update',
        primaryKeyValues: { id: 3 },
        changes: { nonexistent_column: 'boom' }
      }
    ])
    expect(badCommit.ok).toBe(false)
    expect(badCommit.error).toBeTruthy()

    const checkRollback = await reopened.executeQuery(
      'SELECT primary_color FROM brand_palettes WHERE id = 1'
    )
    expect(checkRollback.rows[0]?.primary_color).toBe('#14B8A6')

    await reopened.disconnect()
  })

  it('manages connections with optional SecretBox encryption and disconnects on delete', async () => {
    const secretBox: SecretBox = {
      encrypt: (plain) => Buffer.from(plain, 'utf-8').toString('base64'),
      decrypt: (cipher) => Buffer.from(cipher, 'base64').toString('utf-8')
    }

    const manager = new ConnectionManager(tmpDir, secretBox)
    const demo = await manager.ensureDemoSeeded()
    expect(demo?.isDemo).toBe(true)

    const saved = await manager.saveConnection({
      name: 'Local PG',
      dialect: 'postgres',
      host: '127.0.0.1',
      port: 5432,
      user: 'postgres',
      password: 'super-secret-password',
      database: 'appdb'
    })

    // Ensure plaintext password is NOT written to connections.json
    const rawJson = fs.readFileSync(path.join(tmpDir, 'connections.json'), 'utf-8')
    expect(rawJson).not.toContain('super-secret-password')

    // Ensure decrypted password is returned via listConnections
    const listed = manager.listConnections()
    expect(listed.find((c) => c.id === saved.id)?.password).toBe('super-secret-password')

    // Connect demo sqlite and verify delete disconnects cleanly and stays deleted on re-seed
    const connectRes = await manager.connect(demo!.id)
    expect(connectRes.ok).toBe(true)
    await manager.deleteConnection(demo!.id)
    expect(manager.getConnection(demo!.id)).toBeUndefined()

    const managerRestart = new ConnectionManager(tmpDir, secretBox)
    await managerRestart.ensureDemoSeeded()
    expect(managerRestart.getConnection(demo!.id)).toBeUndefined()

    await manager.disconnectAll()
    await managerRestart.disconnectAll()
  })
})
