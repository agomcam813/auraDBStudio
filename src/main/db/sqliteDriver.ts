import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js'
import type {
  ColumnMeta,
  CommitMutationsResult,
  ConnectionConfig,
  ConnectionTestResult,
  ConstraintInfo,
  DatabaseAdminInfo,
  DatabaseAutoEventInfo,
  QueryResult,
  SchemaDetails,
  SchemaItem,
  TableDataRequest,
  TableItem,
  TableMutation,
  TableStorageItem,
  ViewInfo
} from '@shared/types'
import {
  formatError,
  getLocalDiskSpace,
  isMutatingSql,
  serializeRows,
  type DatabaseDriver
} from './driver'
import { buildMutationQuery, buildSelectQuery, quoteIdent } from './sqlBuilder'

function resolveSqlWasmPath(file: string): string {
  const unwrapAsar = (p: string): string => {
    if (p.includes('app.asar') && !p.includes('app.asar.unpacked')) {
      const unpacked = p.replace('app.asar', 'app.asar.unpacked')
      if (fs.existsSync(unpacked)) return unpacked
    }
    return p
  }

  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      const req = createRequire(import.meta.url)
      return unwrapAsar(req.resolve(`sql.js/dist/${file}`))
    }
  } catch {
    // fallback below
  }

  try {
    if (typeof __filename === 'string') {
      const req = createRequire(__filename)
      return unwrapAsar(req.resolve(`sql.js/dist/${file}`))
    }
  } catch {
    // fallback below
  }

  const candidates: string[] = [
    path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', file)
  ]
  if (typeof __dirname === 'string') {
    candidates.push(
      path.resolve(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', file),
      path.resolve(__dirname, '..', 'node_modules', 'sql.js', 'dist', file),
      path.resolve(__dirname, 'sql.js', 'dist', file),
      path.resolve(__dirname, file)
    )
  }

  for (const candidate of candidates) {
    const resolved = unwrapAsar(candidate)
    if (fs.existsSync(resolved)) {
      return resolved
    }
  }
  return file
}

let sqlJsPromise: Promise<SqlJsStatic> | null = null

export function loadSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: (file: string) => resolveSqlWasmPath(file)
    })
  }
  return sqlJsPromise
}

function normalizeSqliteParam(val: unknown): SqlValue {
  if (val === null || val === undefined) return null
  if (typeof val === 'boolean') return val ? 1 : 0
  if (typeof val === 'number' || typeof val === 'string') return val
  if (typeof val === 'bigint') {
    const num = Number(val)
    return Number.isSafeInteger(num) ? num : val.toString()
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString()
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(val)) {
    return new Uint8Array(val)
  }
  if (val instanceof Uint8Array) {
    return val
  }
  return JSON.stringify(val)
}

export function writeDatabaseAtomic(filePath: string, data: Uint8Array): void {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  try {
    fs.writeFileSync(tmpPath, data)
    fs.renameSync(tmpPath, filePath)
  } catch {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath)
      }
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(filePath, data)
  }
}

function rowsFromExecResult(result: { columns: string[]; values: SqlValue[][] }): {
  columns: ColumnMeta[]
  rows: Record<string, unknown>[]
} {
  const columns: ColumnMeta[] = result.columns.map((name) => ({
    name,
    dataType: 'unknown',
    nullable: true,
    defaultValue: null,
    isPrimaryKey: false
  }))
  const rows = result.values.map((vals) => {
    const row: Record<string, unknown> = {}
    for (let i = 0; i < result.columns.length; i += 1) {
      row[result.columns[i]] = vals[i]
    }
    return row
  })
  return { columns, rows: serializeRows(rows) }
}

export class SqliteDriver implements DatabaseDriver {
  readonly dialect = 'sqlite' as const
  private readonly filePath: string
  private db: Database | null = null

  constructor(config: Partial<ConnectionConfig>) {
    this.filePath = config.filePath || config.database || ':memory:'
  }

  private get isMemory(): boolean {
    return this.filePath === ':memory:'
  }

  private async ensureDb(): Promise<Database> {
    if (this.db) return this.db
    const SQL = await loadSqlJs()
    if (!this.isMemory && fs.existsSync(this.filePath)) {
      const stat = fs.statSync(this.filePath)
      if (stat.size > 0) {
        const buffer = fs.readFileSync(this.filePath)
        this.db = new SQL.Database(new Uint8Array(buffer))
        return this.db
      }
    }
    this.db = new SQL.Database()
    if (!this.isMemory) {
      this.persist()
    }
    return this.db
  }

  private persist(): void {
    if (!this.db || this.isMemory) return
    writeDatabaseAtomic(this.filePath, this.db.export())
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = performance.now()
    let tempDb: Database | null = null
    try {
      const SQL = await loadSqlJs()
      if (!this.isMemory) {
        if (!fs.existsSync(this.filePath)) {
          return {
            ok: false,
            latencyMs: Math.round(performance.now() - start),
            error: `SQLite file not found: ${this.filePath}`
          }
        }
        const stat = fs.statSync(this.filePath)
        if (stat.size > 0) {
          const buffer = fs.readFileSync(this.filePath)
          tempDb = new SQL.Database(new Uint8Array(buffer))
        } else {
          tempDb = new SQL.Database()
        }
      } else {
        tempDb = new SQL.Database()
      }
      const res = tempDb.exec('SELECT sqlite_version() AS version')
      const version = res[0]?.values[0]?.[0]
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: version ? `SQLite ${String(version)}` : 'SQLite'
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    } finally {
      if (tempDb) {
        tempDb.close()
      }
    }
  }

  async connect(): Promise<ConnectionTestResult> {
    const start = performance.now()
    try {
      const db = await this.ensureDb()
      const res = db.exec('SELECT sqlite_version() AS version')
      const version = res[0]?.values[0]?.[0]
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: version ? `SQLite ${String(version)}` : 'SQLite'
      }
    } catch (err) {
      await this.disconnect()
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    }
  }

  async disconnect(): Promise<void> {
    if (this.db) {
      const current = this.db
      this.db = null
      current.close()
    }
  }

  async getSchemas(): Promise<SchemaItem[]> {
    const db = await this.ensureDb()
    const res = db.exec(
      `SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name`
    )
    const tables: TableItem[] = []
    if (res.length > 0) {
      for (const row of res[0].values) {
        const name = String(row[0])
        const rawType = String(row[1]).toLowerCase()
        const type: 'table' | 'view' = rawType === 'view' ? 'view' : 'table'
        let estimatedRows: number | undefined
        if (type === 'table') {
          try {
            const countRes = db.exec(`SELECT COUNT(*) FROM ${quoteIdent(name, 'sqlite')}`)
            const cnt = countRes[0]?.values[0]?.[0]
            if (typeof cnt === 'number') estimatedRows = cnt
          } catch {
            estimatedRows = undefined
          }
        }
        const cols = await this.getColumns('main', name)
        tables.push({
          schema: 'main',
          name,
          type,
          estimatedRows,
          columns: cols.map((c) => ({
            name: c.name,
            dataType: c.dataType,
            isPrimaryKey: c.isPrimaryKey,
            nullable: c.nullable
          }))
        })
      }
    }
    return [{ name: 'main', tables }]
  }

  async getColumns(_schema: string, table: string): Promise<ColumnMeta[]> {
    const db = await this.ensureDb()
    const res = db.exec(`PRAGMA table_info(${quoteIdent(table, 'sqlite')})`)
    if (res.length === 0) return []

    const rawRows = res[0].values.map((vals) => ({
      name: String(vals[1]),
      dataType: String(vals[2] ?? 'TEXT'),
      notnull: Number(vals[3] ?? 0),
      defaultValue: vals[4] !== null && vals[4] !== undefined ? String(vals[4]) : null,
      pk: Number(vals[5] ?? 0)
    }))

    const pkCount = rawRows.filter((r) => r.pk > 0).length
    return rawRows.map((r) => {
      const isPrimaryKey = r.pk > 0
      const isAutoIncrement = isPrimaryKey && pkCount === 1 && /^integer$/i.test(r.dataType.trim())
      return {
        name: r.name,
        dataType: r.dataType,
        nullable: r.notnull === 0 && !isPrimaryKey,
        defaultValue: r.defaultValue,
        isPrimaryKey,
        isAutoIncrement
      }
    })
  }

  async getTableData(req: TableDataRequest): Promise<QueryResult> {
    const db = await this.ensureDb()
    const { sql, countSql } = buildSelectQuery(req, 'sqlite')
    const start = performance.now()
    try {
      const columns = await this.getColumns(req.schema, req.table)
      const countRes = db.exec(countSql)
      const totalRows =
        countRes[0]?.values[0]?.[0] !== undefined ? Number(countRes[0].values[0][0]) : 0

      const dataRes = db.exec(sql)
      const rows = dataRes.length > 0 ? rowsFromExecResult(dataRes[0]).rows : []
      const primaryKeys = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)

      return {
        columns,
        rows,
        totalRows,
        durationMs: Math.round(performance.now() - start),
        sql,
        primaryKeys,
        editable: primaryKeys.length > 0
      }
    } catch (err) {
      return {
        columns: [],
        rows: [],
        durationMs: Math.round(performance.now() - start),
        sql,
        primaryKeys: [],
        editable: false,
        error: formatError(err)
      }
    }
  }

  async executeQuery(sql: string): Promise<QueryResult> {
    const db = await this.ensureDb()
    const start = performance.now()
    try {
      const results = db.exec(sql)
      const mutating = isMutatingSql(sql)
      let affectedRows: number | undefined
      if (mutating) {
        affectedRows = db.getRowsModified()
        this.persist()
      }

      if (results.length > 0) {
        const last = results[results.length - 1]
        const { columns, rows } = rowsFromExecResult(last)
        return {
          columns,
          rows,
          affectedRows,
          durationMs: Math.round(performance.now() - start),
          sql,
          primaryKeys: [],
          editable: false
        }
      }

      return {
        columns: [],
        rows: [],
        affectedRows,
        durationMs: Math.round(performance.now() - start),
        sql,
        primaryKeys: [],
        editable: false
      }
    } catch (err) {
      return {
        columns: [],
        rows: [],
        durationMs: Math.round(performance.now() - start),
        sql,
        primaryKeys: [],
        editable: false,
        error: formatError(err)
      }
    }
  }

  async commitMutations(
    schema: string,
    table: string,
    mutations: TableMutation[]
  ): Promise<CommitMutationsResult> {
    const start = performance.now()
    if (mutations.length === 0) {
      return { ok: true, appliedCount: 0, executedSql: [], durationMs: 0 }
    }

    const db = await this.ensureDb()
    const executedSql: string[] = []
    try {
      db.run('BEGIN TRANSACTION')
      let appliedCount = 0
      for (const mutation of mutations) {
        const { sql, params, previewSql } = buildMutationQuery(mutation, schema, table, 'sqlite')
        db.run(sql, params.map(normalizeSqliteParam))
        executedSql.push(previewSql)
        appliedCount += 1
      }
      db.run('COMMIT')
      this.persist()
      return {
        ok: true,
        appliedCount,
        executedSql,
        durationMs: Math.round(performance.now() - start)
      }
    } catch (err) {
      try {
        db.run('ROLLBACK')
      } catch {
        // SQLite may have already rolled back on certain constraint errors
      }
      return {
        ok: false,
        appliedCount: 0,
        executedSql,
        durationMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    }
  }

  async getSchemaDetails(schema: string): Promise<SchemaDetails> {
    const db = await this.ensureDb()
    const allSchemas = await this.getSchemas()
    const schemaItem = allSchemas.find((s) => s.name === schema) ?? allSchemas[0]
    const tables = schemaItem?.tables ?? []

    const masterRes = db.exec(
      `SELECT name, type, sql FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name`
    )
    const sqlByName = new Map<string, string>()
    if (masterRes.length > 0) {
      for (const row of masterRes[0].values) {
        if (row[0] && row[2]) {
          sqlByName.set(String(row[0]), String(row[2]))
        }
      }
    }

    const views: ViewInfo[] = tables
      .filter((t) => t.type === 'view')
      .map((t) => ({
        schema: t.schema,
        name: t.name,
        definition: sqlByName.get(t.name) ?? null,
        columns: t.columns ?? []
      }))

    const constraints: ConstraintInfo[] = []
    for (const tbl of tables) {
      if (tbl.type !== 'table') continue
      const cols = await this.getColumns(tbl.schema, tbl.name)
      const pkCols = cols.filter((c) => c.isPrimaryKey).map((c) => c.name)
      if (pkCols.length > 0) {
        constraints.push({
          name: `pk_${tbl.name}`,
          schema: tbl.schema,
          table: tbl.name,
          type: 'PRIMARY KEY',
          columns: pkCols
        })
      }

      // Foreign keys
      try {
        const fkRes = db.exec(`PRAGMA foreign_key_list(${quoteIdent(tbl.name, 'sqlite')})`)
        if (fkRes.length > 0) {
          const fkGroups = new Map<
            number,
            {
              table: string
              columns: string[]
              foreignColumns: string[]
              updateRule?: string
              deleteRule?: string
            }
          >()
          for (const row of fkRes[0].values) {
            const id = Number(row[0])
            let g = fkGroups.get(id)
            if (!g) {
              g = {
                table: String(row[2]),
                columns: [],
                foreignColumns: [],
                updateRule: row[5] ? String(row[5]) : undefined,
                deleteRule: row[6] ? String(row[6]) : undefined
              }
              fkGroups.set(id, g)
            }
            g.columns.push(String(row[3]))
            g.foreignColumns.push(String(row[4] ?? ''))
          }
          for (const [id, g] of fkGroups.entries()) {
            constraints.push({
              name: `fk_${tbl.name}_${id}`,
              schema: tbl.schema,
              table: tbl.name,
              type: 'FOREIGN KEY',
              columns: g.columns,
              foreignSchema: tbl.schema,
              foreignTable: g.table,
              foreignColumns: g.foreignColumns.filter(Boolean),
              updateRule: g.updateRule,
              deleteRule: g.deleteRule
            })
          }
        }
      } catch {
        // ignore
      }

      // Unique constraints
      try {
        const idxRes = db.exec(`PRAGMA index_list(${quoteIdent(tbl.name, 'sqlite')})`)
        if (idxRes.length > 0) {
          for (const row of idxRes[0].values) {
            const idxName = String(row[1])
            const unique = Number(row[2]) === 1
            const origin = String(row[3] ?? '')
            const partial = Number(row[4] ?? 0) === 1
            if (unique && origin !== 'pk') {
              const infoRes = db.exec(`PRAGMA index_info(${quoteIdent(idxName, 'sqlite')})`)
              const idxCols =
                infoRes.length > 0 ? infoRes[0].values.map((r) => String(r[2])) : []
              constraints.push({
                name: idxName,
                schema: tbl.schema,
                table: tbl.name,
                type: 'UNIQUE',
                columns: idxCols,
                isPartial: partial || undefined
              })
            }
          }
        }
      } catch {
        // ignore
      }

      // CHECK constraints extracted from DDL
      const ddl = sqlByName.get(tbl.name)
      if (ddl) {
        const checkRegex = /CHECK\s*\(([^()]+(?:\([^()]*\)[^()]*)*)\)/gi
        let match: RegExpExecArray | null
        let checkIdx = 1
        while ((match = checkRegex.exec(ddl)) !== null) {
          constraints.push({
            name: `chk_${tbl.name}_${checkIdx++}`,
            schema: tbl.schema,
            table: tbl.name,
            type: 'CHECK',
            columns: [],
            definition: `CHECK (${match[1].trim()})`
          })
        }
      }
    }

    return {
      schema: schemaItem?.name ?? schema,
      tables,
      views,
      constraints
    }
  }

  async getDatabaseAdminInfo(): Promise<DatabaseAdminInfo> {
    const db = await this.ensureDb()
    let pageSize = 4096
    let pageCount = 0
    let freelistCount = 0
    try {
      const ps = db.exec('PRAGMA page_size')
      const pc = db.exec('PRAGMA page_count')
      const fc = db.exec('PRAGMA freelist_count')
      pageSize = Number(ps[0]?.values[0]?.[0] ?? 4096)
      pageCount = Number(pc[0]?.values[0]?.[0] ?? 0)
      freelistCount = Number(fc[0]?.values[0]?.[0] ?? 0)
    } catch {
      // ignore
    }

    let usedBytes = pageSize * pageCount
    if (!this.isMemory && fs.existsSync(this.filePath)) {
      try {
        usedBytes = fs.statSync(this.filePath).size
      } catch {
        // keep page estimate
      }
    }

    const disk = this.isMemory ? null : getLocalDiskSpace(path.dirname(this.filePath))
    const freeBytes = disk ? disk.freeBytes : freelistCount * pageSize
    const totalCapacityBytes = disk ? disk.totalCapacityBytes : null
    const freeSource = disk ? 'local_disk' : 'engine_free'

    const schemas = await this.getSchemas()
    const allTables = schemas[0]?.tables.filter((t) => t.type === 'table') ?? []
    const totalRows = allTables.reduce((sum, t) => sum + (t.estimatedRows ?? 0), 0)
    const tables: TableStorageItem[] = allTables
      .map((t) => {
        const ratio =
          totalRows > 0
            ? (t.estimatedRows ?? 0) / totalRows
            : allTables.length > 0
              ? 1 / allTables.length
              : 0
        const estBytes = Math.round(usedBytes * ratio)
        return {
          schema: t.schema,
          name: t.name,
          rowEstimate: t.estimatedRows,
          dataBytes: estBytes,
          indexBytes: 0,
          totalBytes: estBytes
        }
      })
      .sort((a, b) => b.totalBytes - a.totalBytes)

    const events: DatabaseAutoEventInfo[] = []
    try {
      const trgRes = db.exec(
        `SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name`
      )
      if (trgRes.length > 0) {
        for (const row of trgRes[0].values) {
          const def = row[2] ? String(row[2]) : ''
          const timingMatch = /\b(BEFORE|AFTER|INSTEAD OF)\b/i.exec(def)
          const eventMatch = /\b(BEFORE|AFTER|INSTEAD OF)\s+(INSERT|UPDATE|DELETE)\b/i.exec(def)
          events.push({
            name: String(row[0]),
            kind: 'trigger',
            schema: 'main',
            target: `main.${String(row[1])}`,
            timingOrSchedule: timingMatch ? timingMatch[1].toUpperCase() : 'TRIGGER',
            event: eventMatch ? eventMatch[2].toUpperCase() : 'EVENT',
            enabled: true,
            definition: def || null
          })
        }
      }
    } catch {
      // ignore
    }

    return {
      storage: {
        databaseName: this.isMemory ? ':memory:' : path.basename(this.filePath),
        usedBytes,
        freeBytes,
        totalCapacityBytes,
        freeSource,
        tables
      },
      roles: [
        {
          name: 'local_file_user',
          isSuperuser: true,
          canLogin: true,
          canCreateDb: true,
          canCreateRole: false,
          memberOf: [],
          isSystem: false
        }
      ],
      events,
      schedulerNote:
        'SQLite es un motor local sin roles de servidor ni planificador cron nativo. Se muestran triggers y espacio de disco local.'
    }
  }
}
