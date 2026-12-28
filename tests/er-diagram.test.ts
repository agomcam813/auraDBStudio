import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConstraintInfo, TableItem } from '@shared/types'
import {
  analyzeTableColumns,
  detectJunctionTables,
  inferFkCardinality
} from '@renderer/utils/erDiagramUtils'
import { SqliteDriver } from '../src/main/db/sqliteDriver'

const USER_TABLE: TableItem = {
  schema: 'public',
  name: 'user',
  type: 'table',
  columns: [
    { name: 'uuid', dataType: 'uuid', isPrimaryKey: true, nullable: false },
    { name: 'email', dataType: 'varchar', nullable: false }
  ]
}

const PROFILE_TABLE: TableItem = {
  schema: 'public',
  name: 'profile',
  type: 'table',
  columns: [
    { name: 'uuid', dataType: 'uuid', isPrimaryKey: true, nullable: false },
    { name: 'user_uuid', dataType: 'uuid', nullable: false },
    { name: 'bio', dataType: 'text', nullable: true }
  ]
}

const MONTHLY_BALANCE_TABLE: TableItem = {
  schema: 'public',
  name: 'monthly_balance',
  type: 'table',
  columns: [
    { name: 'uuid', dataType: 'uuid', isPrimaryKey: true, nullable: false },
    { name: 'year', dataType: 'integer', nullable: false },
    { name: 'month', dataType: 'integer', nullable: false },
    { name: 'user_uuid', dataType: 'uuid', nullable: false }
  ]
}

const TRANSACTION_TABLE: TableItem = {
  schema: 'public',
  name: 'transaction',
  type: 'table',
  columns: [
    { name: 'uuid', dataType: 'uuid', isPrimaryKey: true, nullable: false },
    { name: 'title', dataType: 'varchar', nullable: false },
    { name: 'note', dataType: 'text', nullable: true },
    { name: 'amount', dataType: 'double precision', nullable: false },
    { name: 'user_uuid', dataType: 'uuid', nullable: false },
    { name: 'category_uuid', dataType: 'uuid', nullable: true }
  ]
}

const USER_ROLE_BRIDGE: TableItem = {
  schema: 'public',
  name: 'user_role',
  type: 'table',
  columns: [
    { name: 'user_uuid', dataType: 'uuid', isPrimaryKey: true, nullable: false },
    { name: 'role_uuid', dataType: 'uuid', isPrimaryKey: true, nullable: false }
  ]
}

const SURROGATE_BRIDGE: TableItem = {
  schema: 'public',
  name: 'tag_link',
  type: 'table',
  columns: [
    { name: 'id', dataType: 'integer', isPrimaryKey: true, nullable: false },
    { name: 'user_uuid', dataType: 'uuid', nullable: false },
    { name: 'tag_uuid', dataType: 'uuid', nullable: false },
    { name: 'created_at', dataType: 'timestamp', nullable: false }
  ]
}

const CONSTRAINTS: ConstraintInfo[] = [
  { name: 'pk_user', schema: 'public', table: 'user', type: 'PRIMARY KEY', columns: ['uuid'] },
  { name: 'uq_user_email', schema: 'public', table: 'user', type: 'UNIQUE', columns: ['email'] },
  { name: 'pk_profile', schema: 'public', table: 'profile', type: 'PRIMARY KEY', columns: ['uuid'] },
  { name: 'uq_profile_user', schema: 'public', table: 'profile', type: 'UNIQUE', columns: ['user_uuid'] },
  {
    name: 'fk_profile_user',
    schema: 'public',
    table: 'profile',
    type: 'FOREIGN KEY',
    columns: ['user_uuid'],
    foreignSchema: 'public',
    foreignTable: 'user',
    foreignColumns: ['uuid']
  },
  {
    name: 'uq_mb_user_period',
    schema: 'public',
    table: 'monthly_balance',
    type: 'UNIQUE',
    columns: ['user_uuid', 'year', 'month']
  },
  {
    name: 'fk_mb_user',
    schema: 'public',
    table: 'monthly_balance',
    type: 'FOREIGN KEY',
    columns: ['user_uuid'],
    foreignSchema: 'public',
    foreignTable: 'user',
    foreignColumns: ['uuid']
  },
  {
    name: 'fk_tx_user',
    schema: 'public',
    table: 'transaction',
    type: 'FOREIGN KEY',
    columns: ['user_uuid'],
    foreignSchema: 'public',
    foreignTable: 'user',
    foreignColumns: ['uuid']
  },
  {
    name: 'fk_tx_cat',
    schema: 'public',
    table: 'transaction',
    type: 'FOREIGN KEY',
    columns: ['category_uuid'],
    foreignSchema: 'public',
    foreignTable: 'category',
    foreignColumns: ['uuid']
  },
  {
    name: 'pk_user_role',
    schema: 'public',
    table: 'user_role',
    type: 'PRIMARY KEY',
    columns: ['user_uuid', 'role_uuid']
  },
  {
    name: 'fk_ur_user',
    schema: 'public',
    table: 'user_role',
    type: 'FOREIGN KEY',
    columns: ['user_uuid'],
    foreignTable: 'user',
    foreignColumns: ['uuid']
  },
  {
    name: 'fk_ur_role',
    schema: 'public',
    table: 'user_role',
    type: 'FOREIGN KEY',
    columns: ['role_uuid'],
    foreignTable: 'role',
    foreignColumns: ['uuid']
  },
  {
    name: 'fk_tl_user',
    schema: 'public',
    table: 'tag_link',
    type: 'FOREIGN KEY',
    columns: ['user_uuid'],
    foreignTable: 'user',
    foreignColumns: ['uuid']
  },
  {
    name: 'fk_tl_tag',
    schema: 'public',
    table: 'tag_link',
    type: 'FOREIGN KEY',
    columns: ['tag_uuid'],
    foreignTable: 'tag',
    foreignColumns: ['uuid']
  }
]

describe('erDiagramUtils', () => {
  it('detects 1:1 for single UNIQUE FK and N:1 for non-unique or composite-unique FK', () => {
    const fkProfile = CONSTRAINTS.find((c) => c.name === 'fk_profile_user')!
    expect(inferFkCardinality(fkProfile, PROFILE_TABLE, CONSTRAINTS)).toEqual({
      kind: '1:1',
      label: '1:1',
      detailedLabel: '1 : 1',
      sourceMany: false,
      targetOptional: false
    })

    const fkMb = CONSTRAINTS.find((c) => c.name === 'fk_mb_user')!
    expect(inferFkCardinality(fkMb, MONTHLY_BALANCE_TABLE, CONSTRAINTS)).toEqual({
      kind: 'N:1',
      label: 'N:1',
      detailedLabel: 'N : 1',
      sourceMany: true,
      targetOptional: false
    })

    const fkTxCat = CONSTRAINTS.find((c) => c.name === 'fk_tx_cat')!
    expect(inferFkCardinality(fkTxCat, TRANSACTION_TABLE, CONSTRAINTS)).toEqual({
      kind: 'N:1',
      label: 'N:1',
      detailedLabel: 'N : 0..1',
      sourceMany: true,
      targetOptional: true
    })
  })

  it('detects N:M bridge tables without flagging domain entities like transaction', () => {
    const bridges = detectJunctionTables(
      [USER_TABLE, TRANSACTION_TABLE, USER_ROLE_BRIDGE, SURROGATE_BRIDGE],
      CONSTRAINTS
    )
    expect(bridges.has('user_role')).toBe(true)
    expect(bridges.has('tag_link')).toBe(true)
    expect(bridges.has('transaction')).toBe(false)
    expect(bridges.has('user')).toBe(false)
  })

  it('analyzes single UNIQUE, composite UNIQUE, PK, FK, and nullability per column', () => {
    const userCols = analyzeTableColumns(USER_TABLE, CONSTRAINTS)
    expect(userCols.get('email')?.isUniqueSingle).toBe(true)
    expect(userCols.get('email')?.nullable).toBe(false)
    expect(userCols.get('uuid')?.isPk).toBe(true)

    const mbCols = analyzeTableColumns(MONTHLY_BALANCE_TABLE, CONSTRAINTS)
    expect(mbCols.get('user_uuid')?.isUniqueSingle).toBe(false)
    expect(mbCols.get('user_uuid')?.compositeUniqueGroups).toEqual([
      ['user_uuid', 'year', 'month']
    ])
    expect(mbCols.get('user_uuid')?.isFk).toBe(true)
    expect(mbCols.get('user_uuid')?.fkTargets).toEqual(['user.uuid'])
  })
})

describe('SqliteDriver unique indexes and nullable metadata', () => {
  let tmpDir: string
  let dbFile: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auradb-er-test-'))
    dbFile = path.join(tmpDir, 'er.sqlite')
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('reports CREATE UNIQUE INDEX entries and column nullability', async () => {
    const driver = new SqliteDriver({
      id: 'er-sqlite',
      name: 'ER SQLite',
      dialect: 'sqlite',
      database: 'er.sqlite',
      filePath: dbFile,
      createdAt: new Date().toISOString()
    })
    await driver.connect()
    await driver.executeQuery(`
      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL,
        nickname TEXT
      )
    `)
    await driver.executeQuery(`CREATE UNIQUE INDEX idx_accounts_slug ON accounts(slug)`)

    const schemas = await driver.getSchemas()
    const accounts = schemas[0].tables.find((t) => t.name === 'accounts')
    expect(accounts?.columns?.find((c) => c.name === 'slug')?.nullable).toBe(false)
    expect(accounts?.columns?.find((c) => c.name === 'nickname')?.nullable).toBe(true)

    const details = await driver.getSchemaDetails('main')
    const slugUnique = details.constraints.find(
      (c) => c.type === 'UNIQUE' && c.table === 'accounts' && c.columns.includes('slug')
    )
    expect(slugUnique).toBeDefined()
    expect(slugUnique?.name).toBe('idx_accounts_slug')

    await driver.disconnect()
  })
})
