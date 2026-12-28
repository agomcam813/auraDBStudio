import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getNextSqlTabNumber } from '@renderer/utils/tabUtils'
import { SqliteDriver } from '../src/main/db/sqliteDriver'

describe('getNextSqlTabNumber', () => {
  it('returns 1 when there are no SQL tabs open', () => {
    expect(getNextSqlTabNumber([])).toBe(1)
    expect(getNextSqlTabNumber([{ type: 'table', title: 'user' }])).toBe(1)
  })

  it('reuses smallest available number after closing tabs', () => {
    expect(
      getNextSqlTabNumber([
        { type: 'query', title: 'SQL 1' },
        { type: 'query', title: 'SQL 3' }
      ])
    ).toBe(2)

    expect(
      getNextSqlTabNumber([
        { type: 'query', title: 'SQL 2' },
        { type: 'query', title: 'SQL 3' }
      ])
    ).toBe(1)
  })

  it('resets back to 1 when all SQL tabs are closed', () => {
    const afterCloseAll = [{ type: 'schema', title: 'public · esquema' }]
    expect(getNextSqlTabNumber(afterCloseAll)).toBe(1)
  })
})

describe('SqliteDriver getSchemaDetails and getDatabaseAdminInfo', () => {
  let tmpDir: string
  let dbFile: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auradb-admin-test-'))
    dbFile = path.join(tmpDir, 'test.sqlite')
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('returns views, constraints (PK, FK, UNIQUE, CHECK), storage, roles, and triggers', async () => {
    const driver = new SqliteDriver({
      id: 'test-sqlite',
      name: 'Test SQLite',
      dialect: 'sqlite',
      database: 'test.sqlite',
      filePath: dbFile,
      createdAt: new Date().toISOString()
    })

    await driver.connect()
    await driver.executeQuery(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        age INTEGER CHECK (age >= 0)
      )
    `)
    await driver.executeQuery(`
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        total REAL CHECK (total >= 0),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `)
    await driver.executeQuery(`
      CREATE VIEW user_orders_view AS
      SELECT u.email, o.total FROM users u JOIN orders o ON o.user_id = u.id
    `)
    await driver.executeQuery(`
      CREATE TRIGGER trg_orders_audit
      AFTER INSERT ON orders
      BEGIN
        SELECT 1;
      END
    `)
    await driver.executeQuery(`INSERT INTO users (email, age) VALUES ('a@b.com', 30)`)
    await driver.executeQuery(`INSERT INTO orders (user_id, total) VALUES (1, 99.5)`)

    const details = await driver.getSchemaDetails('main')
    expect(details.schema).toBe('main')
    expect(details.tables.map((t) => t.name)).toContain('users')
    expect(details.tables.map((t) => t.name)).toContain('orders')
    expect(details.views).toHaveLength(1)
    expect(details.views[0].name).toBe('user_orders_view')
    expect(details.views[0].definition).toMatch(/CREATE VIEW/i)

    const types = new Set(details.constraints.map((c) => c.type))
    expect(types.has('PRIMARY KEY')).toBe(true)
    expect(types.has('FOREIGN KEY')).toBe(true)
    expect(types.has('UNIQUE')).toBe(true)
    expect(types.has('CHECK')).toBe(true)

    const fk = details.constraints.find((c) => c.type === 'FOREIGN KEY')
    expect(fk?.table).toBe('orders')
    expect(fk?.foreignTable).toBe('users')
    expect(fk?.deleteRule).toBe('CASCADE')

    const admin = await driver.getDatabaseAdminInfo()
    expect(admin.storage.usedBytes).toBeGreaterThan(0)
    expect(admin.storage.freeBytes).not.toBeNull()
    expect(admin.storage.tables.length).toBeGreaterThanOrEqual(2)
    expect(admin.roles.length).toBeGreaterThanOrEqual(1)
    expect(admin.events.some((e) => e.name === 'trg_orders_audit' && e.kind === 'trigger')).toBe(
      true
    )

    await driver.disconnect()
  })
})
