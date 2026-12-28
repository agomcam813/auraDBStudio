import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureDemoNoSqlDatabase } from '../src/main/db/demoSeed'
import { MongodbDriver, previewMongoMutations } from '../src/main/db/mongodbDriver'

describe('MongodbDriver (local NoSQL JSON mode) + ensureDemoNoSqlDatabase', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auradb-nosql-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('seeds nested documents, filters, updates/inserts/deletes, and reports admin info', async () => {
    const { filePath, connection } = ensureDemoNoSqlDatabase(tmpDir)
    expect(fs.existsSync(filePath)).toBe(true)

    const driver = new MongodbDriver(connection)
    const connRes = await driver.connect()
    expect(connRes.ok).toBe(true)
    expect(connRes.serverVersion).toMatch(/NoSQL JSON/)

    const schemas = await driver.getSchemas()
    expect(schemas).toHaveLength(1)
    expect(schemas[0].tables.map((t) => t.name)).toEqual(
      expect.arrayContaining(['design_tokens', 'user_events', 'app_configs'])
    )

    const data = await driver.getTableData({
      connectionId: connection.id,
      schema: schemas[0].name,
      table: 'design_tokens',
      limit: 10,
      offset: 0,
      whereClause: '{ "active": true }'
    })
    expect(data.error).toBeUndefined()
    expect(data.primaryKeys).toEqual(['_id'])
    expect(data.totalRows).toBe(2)
    expect((data.rows[0].palette as Record<string, unknown>).primary).toBe('#6366F1')

    const shellRes = await driver.executeQuery('db.design_tokens.find({ "name": "Coral Sunset" })')
    expect(shellRes.error).toBeUndefined()
    expect(shellRes.rows).toHaveLength(1)

    const preview = previewMongoMutations(
      [{ type: 'update', primaryKeyValues: { _id: 'tok_001' }, changes: { active: false } }],
      'design_tokens'
    )
    expect(preview[0]).toContain('db.design_tokens.updateOne')

    const commit = await driver.commitMutations(schemas[0].name, 'design_tokens', [
      { type: 'update', primaryKeyValues: { _id: 'tok_001' }, changes: { active: false } },
      { type: 'insert', values: { name: 'Nord Frost', active: true, palette: { primary: '#88C0D0' } } },
      { type: 'delete', primaryKeyValues: { _id: 'tok_003' } }
    ])
    expect(commit.ok).toBe(true)
    expect(commit.appliedCount).toBe(3)

    const after = await driver.getTableData({
      connectionId: connection.id,
      schema: schemas[0].name,
      table: 'design_tokens',
      limit: 20,
      offset: 0
    })
    expect(after.totalRows).toBe(3)
    expect(after.rows.find((r) => r._id === 'tok_001')?.active).toBe(false)
    expect(after.rows.find((r) => r.name === 'Nord Frost')).toBeDefined()
    expect(after.rows.find((r) => r._id === 'tok_003')).toBeUndefined()

    const admin = await driver.getDatabaseAdminInfo()
    expect(admin.storage.usedBytes).toBeGreaterThan(0)
    expect(admin.storage.tables.length).toBe(3)

    await driver.disconnect()
  })
})
