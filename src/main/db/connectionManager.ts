import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type { ConnectionConfig, ConnectionTestResult } from '@shared/types'
import {
  ensureDemoDatabase,
  ensureDemoNoSqlDatabase,
  DEMO_CONNECTION_ID,
  DEMO_NOSQL_CONNECTION_ID
} from './demoSeed'
import type { DatabaseDriver } from './driver'
import { MongodbDriver } from './mongodbDriver'
import { MysqlDriver } from './mysqlDriver'
import { PostgresDriver } from './postgresDriver'
import { SqliteDriver } from './sqliteDriver'

export interface SecretBox {
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

interface StoredConnection extends Omit<ConnectionConfig, 'password'> {
  password?: string
  passwordEnc?: string
}

const CONNECTIONS_FILENAME = 'connections.json'
const DEMO_STATE_FILENAME = 'demo-state.json'

function createDriver(config: Partial<ConnectionConfig>): DatabaseDriver {
  switch (config.dialect) {
    case 'postgres':
      return new PostgresDriver(config)
    case 'mysql':
      return new MysqlDriver(config)
    case 'sqlite':
      return new SqliteDriver(config)
    case 'mongodb':
      return new MongodbDriver(config)
    default:
      throw new Error(`Unsupported database dialect: ${String(config.dialect)}`)
  }
}

export class ConnectionManager {
  private readonly userDataDir: string
  private readonly storePath: string
  private readonly demoStatePath: string
  private readonly secretBox?: SecretBox
  private readonly drivers = new Map<string, DatabaseDriver>()

  constructor(userDataDir: string, secretBox?: SecretBox) {
    this.userDataDir = userDataDir
    this.storePath = path.join(userDataDir, CONNECTIONS_FILENAME)
    this.demoStatePath = path.join(userDataDir, DEMO_STATE_FILENAME)
    this.secretBox = secretBox
  }

  private readDismissedDemoIds(): Set<string> {
    try {
      if (!fs.existsSync(this.demoStatePath)) return new Set()
      const raw = fs.readFileSync(this.demoStatePath, 'utf-8')
      const parsed = JSON.parse(raw) as { dismissedDemoIds?: unknown }
      if (Array.isArray(parsed.dismissedDemoIds)) {
        return new Set(parsed.dismissedDemoIds.map(String))
      }
      return new Set()
    } catch {
      return new Set()
    }
  }

  private markDemoDismissed(id: string): void {
    const dismissed = this.readDismissedDemoIds()
    dismissed.add(id)
    fs.mkdirSync(this.userDataDir, { recursive: true })
    fs.writeFileSync(
      this.demoStatePath,
      JSON.stringify({ dismissedDemoIds: Array.from(dismissed) }, null, 2),
      'utf-8'
    )
  }

  private readStore(): StoredConnection[] {
    try {
      if (!fs.existsSync(this.storePath)) return []
      const raw = fs.readFileSync(this.storePath, 'utf-8')
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? (parsed as StoredConnection[]) : []
    } catch {
      return []
    }
  }

  private writeStore(records: StoredConnection[]): void {
    fs.mkdirSync(this.userDataDir, { recursive: true })
    const tmpPath = `${this.storePath}.tmp-${process.pid}-${Date.now()}`
    const payload = JSON.stringify(records, null, 2)
    try {
      fs.writeFileSync(tmpPath, payload, 'utf-8')
      fs.renameSync(tmpPath, this.storePath)
    } catch {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      } catch {
        // ignore cleanup failure
      }
      fs.writeFileSync(this.storePath, payload, 'utf-8')
    }
  }

  private deserializeRecord(record: StoredConnection): ConnectionConfig {
    const { passwordEnc, password, ...rest } = record
    let resolvedPassword = password
    if (passwordEnc !== undefined && this.secretBox) {
      try {
        resolvedPassword = this.secretBox.decrypt(passwordEnc)
      } catch {
        resolvedPassword = undefined
      }
    }
    return {
      ...rest,
      ...(resolvedPassword !== undefined ? { password: resolvedPassword } : {})
    }
  }

  private serializeRecord(config: ConnectionConfig): StoredConnection {
    const { password, ...rest } = config
    if (password === undefined || password === '') {
      return { ...rest }
    }
    if (this.secretBox) {
      return {
        ...rest,
        passwordEnc: this.secretBox.encrypt(password)
      }
    }
    return { ...rest, password }
  }

  async ensureDemoSeeded(): Promise<ConnectionConfig | null> {
    const dismissed = this.readDismissedDemoIds()
    const records = this.readStore()
    let changed = false
    let resultConn: ConnectionConfig | null = null

    if (!dismissed.has(DEMO_CONNECTION_ID)) {
      const { filePath, connection } = await ensureDemoDatabase(this.userDataDir)
      const existingIdx = records.findIndex((r) => r.id === DEMO_CONNECTION_ID)
      if (existingIdx >= 0) {
        const existing = records[existingIdx]
        if (!existing.filePath || !fs.existsSync(existing.filePath)) {
          records[existingIdx] = { ...existing, filePath, database: connection.database }
          changed = true
        }
        resultConn = this.deserializeRecord(records[existingIdx])
      } else {
        records.unshift(this.serializeRecord(connection))
        changed = true
        resultConn = connection
      }
    }

    if (!dismissed.has(DEMO_NOSQL_CONNECTION_ID)) {
      const { filePath: nosqlPath, connection: nosqlConn } = ensureDemoNoSqlDatabase(this.userDataDir)
      const existingNoSqlIdx = records.findIndex((r) => r.id === DEMO_NOSQL_CONNECTION_ID)
      if (existingNoSqlIdx >= 0) {
        const existing = records[existingNoSqlIdx]
        if (!existing.filePath || !fs.existsSync(existing.filePath)) {
          records[existingNoSqlIdx] = {
            ...existing,
            filePath: nosqlPath,
            database: nosqlConn.database
          }
          changed = true
        }
        if (!resultConn) resultConn = this.deserializeRecord(records[existingNoSqlIdx])
      } else {
        const insertAt = Math.min(1, records.length)
        records.splice(insertAt, 0, this.serializeRecord(nosqlConn))
        changed = true
        if (!resultConn) resultConn = nosqlConn
      }
    }

    if (changed) {
      this.writeStore(records)
    }
    return resultConn
  }

  listConnections(): ConnectionConfig[] {
    return this.readStore().map((r) => this.deserializeRecord(r))
  }

  getConnection(id: string): ConnectionConfig | undefined {
    const record = this.readStore().find((r) => r.id === id)
    return record ? this.deserializeRecord(record) : undefined
  }

  async saveConnection(
    conn: Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string }
  ): Promise<ConnectionConfig> {
    const records = this.readStore()
    const existingIdx = conn.id ? records.findIndex((r) => r.id === conn.id) : -1

    let saved: ConnectionConfig
    if (existingIdx >= 0) {
      const previous = this.deserializeRecord(records[existingIdx])
      saved = {
        ...conn,
        id: previous.id,
        createdAt: previous.createdAt,
        password: conn.password !== undefined ? conn.password : previous.password
      }
      records[existingIdx] = this.serializeRecord(saved)
      await this.disconnect(previous.id)
    } else {
      saved = {
        ...conn,
        id: conn.id || crypto.randomUUID(),
        createdAt: new Date().toISOString()
      }
      records.push(this.serializeRecord(saved))
    }

    this.writeStore(records)
    return saved
  }

  async deleteConnection(id: string): Promise<void> {
    await this.disconnect(id)
    const current = this.readStore()
    const target = current.find((r) => r.id === id)
    if (
      target?.isDemo ||
      id === DEMO_CONNECTION_ID ||
      id === DEMO_NOSQL_CONNECTION_ID
    ) {
      this.markDemoDismissed(id)
    }
    const records = current.filter((r) => r.id !== id)
    this.writeStore(records)
  }

  async testConnection(conn: Partial<ConnectionConfig>): Promise<ConnectionTestResult> {
    let target: Partial<ConnectionConfig> = { ...conn }
    if (conn.id) {
      const existing = this.getConnection(conn.id)
      if (existing) {
        target = {
          ...existing,
          ...conn,
          password: conn.password !== undefined ? conn.password : existing.password
        }
      }
    }

    if (!target.dialect) {
      return { ok: false, latencyMs: 0, error: 'Database dialect is required' }
    }

    const driver = createDriver(target)
    try {
      return await driver.testConnection()
    } finally {
      await driver.disconnect().catch(() => {})
    }
  }

  async connect(connectionId: string): Promise<ConnectionTestResult> {
    const config = this.getConnection(connectionId)
    if (!config) {
      return { ok: false, latencyMs: 0, error: `Connection not found: ${connectionId}` }
    }

    await this.disconnect(connectionId)
    const driver = createDriver(config)
    const result = await driver.connect()
    if (result.ok) {
      this.drivers.set(connectionId, driver)
    } else {
      await driver.disconnect().catch(() => {})
    }
    return result
  }

  async disconnect(connectionId: string): Promise<void> {
    const existing = this.drivers.get(connectionId)
    if (existing) {
      this.drivers.delete(connectionId)
      await existing.disconnect().catch(() => {})
    }
  }

  async disconnectAll(): Promise<void> {
    const active = Array.from(this.drivers.values())
    this.drivers.clear()
    await Promise.all(active.map((d) => d.disconnect().catch(() => {})))
  }

  async getDriver(connectionId: string): Promise<DatabaseDriver> {
    const cached = this.drivers.get(connectionId)
    if (cached) return cached

    const result = await this.connect(connectionId)
    if (!result.ok) {
      throw new Error(result.error || `Failed to connect to ${connectionId}`)
    }
    const driver = this.drivers.get(connectionId)
    if (!driver) {
      throw new Error(`Driver unavailable for connection: ${connectionId}`)
    }
    return driver
  }
}
