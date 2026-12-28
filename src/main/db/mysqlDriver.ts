import mysql, {
  type ConnectionOptions,
  type FieldPacket,
  type Pool,
  type ResultSetHeader,
  type RowDataPacket
} from 'mysql2/promise'
import type {
  ColumnMeta,
  CommitMutationsResult,
  ConnectionConfig,
  ConnectionTestResult,
  ConstraintInfo,
  ConstraintType,
  DatabaseAdminInfo,
  DatabaseAutoEventInfo,
  DatabaseRoleInfo,
  QueryResult,
  SchemaDetails,
  SchemaItem,
  TableDataRequest,
  TableMutation,
  TableStorageItem,
  ViewInfo
} from '@shared/types'
import {
  formatError,
  getLocalDiskSpace,
  isLocalHost,
  serializeRows,
  type DatabaseDriver
} from './driver'
import { buildMutationQuery, buildSelectQuery } from './sqlBuilder'

function buildMysqlConfig(conn: Partial<ConnectionConfig>): ConnectionOptions {
  return {
    host: conn.host || 'localhost',
    port: conn.port || 3306,
    user: conn.user || undefined,
    password: conn.password || undefined,
    database: conn.database || undefined,
    ssl: conn.ssl ? { rejectUnauthorized: false } : undefined,
    connectTimeout: 10000
  }
}

export class MysqlDriver implements DatabaseDriver {
  readonly dialect = 'mysql' as const
  private readonly config: Partial<ConnectionConfig>
  private pool: Pool | null = null

  constructor(config: Partial<ConnectionConfig>) {
    this.config = config
  }

  private ensurePool(): Pool {
    if (!this.pool) {
      this.pool = mysql.createPool({
        ...buildMysqlConfig(this.config),
        waitForConnections: true,
        connectionLimit: 5
      })
    }
    return this.pool
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = performance.now()
    let conn: mysql.Connection | null = null
    try {
      conn = await mysql.createConnection(buildMysqlConfig(this.config))
      const [rows] = await conn.query<RowDataPacket[]>('SELECT VERSION() AS version')
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: rows[0]?.version ? String(rows[0].version) : undefined
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    } finally {
      if (conn) {
        await conn.end().catch(() => {})
      }
    }
  }

  async connect(): Promise<ConnectionTestResult> {
    const start = performance.now()
    try {
      const pool = this.ensurePool()
      const [rows] = await pool.query<RowDataPacket[]>('SELECT VERSION() AS version')
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: rows[0]?.version ? String(rows[0].version) : undefined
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
    if (this.pool) {
      const current = this.pool
      this.pool = null
      await current.end().catch(() => {})
    }
  }

  async getSchemas(): Promise<SchemaItem[]> {
    const pool = this.ensurePool()
    const [[rows], [colRows]] = await Promise.all([
      pool.query<RowDataPacket[]>(`
        SELECT
          TABLE_SCHEMA AS table_schema,
          TABLE_NAME AS table_name,
          TABLE_TYPE AS table_type,
          TABLE_ROWS AS estimated_rows
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
        ORDER BY TABLE_SCHEMA, TABLE_NAME
      `),
      pool.query<RowDataPacket[]>(`
        SELECT
          TABLE_SCHEMA AS table_schema,
          TABLE_NAME AS table_name,
          COLUMN_NAME AS column_name,
          COLUMN_TYPE AS column_type,
          DATA_TYPE AS data_type,
          COLUMN_KEY AS column_key,
          IS_NULLABLE AS is_nullable
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
        ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
      `)
    ])

    const columnsMap = new Map<string, NonNullable<SchemaItem['tables'][number]['columns']>>()
    for (const col of colRows) {
      const key = `${String(col.table_schema)}\0${String(col.table_name)}`
      let list = columnsMap.get(key)
      if (!list) {
        list = []
        columnsMap.set(key, list)
      }
      list.push({
        name: String(col.column_name),
        dataType: String(col.column_type || col.data_type || 'unknown'),
        isPrimaryKey: String(col.column_key) === 'PRI',
        nullable: String(col.is_nullable).toUpperCase() === 'YES'
      })
    }

    const grouped = new Map<string, SchemaItem>()
    for (const row of rows) {
      const schemaName = String(row.table_schema)
      const tableName = String(row.table_name)
      let schema = grouped.get(schemaName)
      if (!schema) {
        schema = { name: schemaName, tables: [] }
        grouped.set(schemaName, schema)
      }
      schema.tables.push({
        schema: schemaName,
        name: tableName,
        type: String(row.table_type).toUpperCase().includes('VIEW') ? 'view' : 'table',
        estimatedRows:
          row.estimated_rows !== null && row.estimated_rows !== undefined
            ? Number(row.estimated_rows)
            : undefined,
        columns: columnsMap.get(`${schemaName}\0${tableName}`) ?? []
      })
    }

    return Array.from(grouped.values())
  }

  async getColumns(schema: string, table: string): Promise<ColumnMeta[]> {
    const pool = this.ensurePool()
    const [rows] = await pool.query<RowDataPacket[]>(
      `
      SELECT
        COLUMN_NAME,
        COLUMN_TYPE,
        DATA_TYPE,
        IS_NULLABLE,
        COLUMN_DEFAULT,
        COLUMN_KEY,
        EXTRA,
        COLUMN_COMMENT
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
      ORDER BY ORDINAL_POSITION
      `,
      [schema, table]
    )

    return rows.map((row) => ({
      name: String(row.COLUMN_NAME),
      dataType: String(row.COLUMN_TYPE || row.DATA_TYPE || 'unknown'),
      nullable: String(row.IS_NULLABLE).toUpperCase() === 'YES',
      defaultValue: row.COLUMN_DEFAULT !== null ? String(row.COLUMN_DEFAULT) : null,
      isPrimaryKey: String(row.COLUMN_KEY) === 'PRI',
      isAutoIncrement: String(row.EXTRA ?? '').toLowerCase().includes('auto_increment'),
      comment: row.COLUMN_COMMENT ? String(row.COLUMN_COMMENT) : undefined
    }))
  }

  async getTableData(req: TableDataRequest): Promise<QueryResult> {
    const pool = this.ensurePool()
    const { sql, countSql } = buildSelectQuery(req, 'mysql')
    const start = performance.now()
    try {
      const [columns, countTuple, dataTuple] = await Promise.all([
        this.getColumns(req.schema, req.table),
        pool.query<RowDataPacket[]>(countSql),
        pool.query<RowDataPacket[]>(sql)
      ])
      const countRows = countTuple[0]
      const dataRows = dataTuple[0]
      const primaryKeys = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)
      const totalRows = countRows[0]?.total !== undefined ? Number(countRows[0].total) : 0
      return {
        columns,
        rows: serializeRows(dataRows as Record<string, unknown>[]),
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
    const pool = this.ensurePool()
    const start = performance.now()
    try {
      const [result, fields] = await pool.query(sql)
      if (Array.isArray(result)) {
        const last =
          result.length > 0 && Array.isArray(result[result.length - 1])
            ? (result[result.length - 1] as RowDataPacket[])
            : (result as RowDataPacket[])
        const rows = Array.isArray(last) ? (last as Record<string, unknown>[]) : []
        const fieldPackets = Array.isArray(fields)
          ? (fields.filter((f): f is FieldPacket => Boolean(f && 'name' in f)) as FieldPacket[])
          : []
        const columns: ColumnMeta[] =
          fieldPackets.length > 0
            ? fieldPackets.map((f) => ({
                name: f.name,
                dataType: String(f.columnType ?? f.type ?? 'unknown'),
                nullable: true,
                defaultValue: null,
                isPrimaryKey: false
              }))
            : rows.length > 0
              ? Object.keys(rows[0]).map((name) => ({
                  name,
                  dataType: 'unknown',
                  nullable: true,
                  defaultValue: null,
                  isPrimaryKey: false
                }))
              : []

        return {
          columns,
          rows: serializeRows(rows),
          durationMs: Math.round(performance.now() - start),
          sql,
          primaryKeys: [],
          editable: false
        }
      }

      const header = result as ResultSetHeader
      return {
        columns: [],
        rows: [],
        affectedRows: typeof header.affectedRows === 'number' ? header.affectedRows : undefined,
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

    const pool = this.ensurePool()
    const conn = await pool.getConnection()
    const executedSql: string[] = []
    try {
      await conn.beginTransaction()
      let appliedCount = 0
      for (const mutation of mutations) {
        const { sql, params, previewSql } = buildMutationQuery(mutation, schema, table, 'mysql')
        await conn.query(sql, params)
        executedSql.push(previewSql)
        appliedCount += 1
      }
      await conn.commit()
      return {
        ok: true,
        appliedCount,
        executedSql,
        durationMs: Math.round(performance.now() - start)
      }
    } catch (err) {
      await conn.rollback().catch(() => {})
      return {
        ok: false,
        appliedCount: 0,
        executedSql,
        durationMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    } finally {
      conn.release()
    }
  }

  async getSchemaDetails(schema: string): Promise<SchemaDetails> {
    const pool = this.ensurePool()
    const [allSchemas, viewsTuple, constraintsTuple, fkRefsTuple, checkTuple, uniqueIdxTuple] =
      await Promise.all([
        this.getSchemas(),
        pool
          .query<RowDataPacket[]>(
            `SELECT TABLE_NAME, VIEW_DEFINITION FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME`,
            [schema]
          )
          .catch(() => [[] as RowDataPacket[]]),
        pool
          .query<RowDataPacket[]>(
            `
            SELECT
              tc.CONSTRAINT_NAME,
              tc.TABLE_NAME,
              tc.CONSTRAINT_TYPE,
              kcu.COLUMN_NAME,
              kcu.REFERENCED_TABLE_SCHEMA,
              kcu.REFERENCED_TABLE_NAME,
              kcu.REFERENCED_COLUMN_NAME
            FROM information_schema.TABLE_CONSTRAINTS tc
            LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu
              ON tc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
             AND tc.TABLE_NAME = kcu.TABLE_NAME
             AND tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
            WHERE tc.TABLE_SCHEMA = ?
              AND tc.CONSTRAINT_TYPE IN ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE', 'CHECK')
            ORDER BY tc.TABLE_NAME, tc.CONSTRAINT_TYPE, tc.CONSTRAINT_NAME, kcu.ORDINAL_POSITION
            `,
            [schema]
          )
          .catch(() => [[] as RowDataPacket[]]),
        pool
          .query<RowDataPacket[]>(
            `
            SELECT CONSTRAINT_NAME, TABLE_NAME, UPDATE_RULE, DELETE_RULE
            FROM information_schema.REFERENTIAL_CONSTRAINTS
            WHERE CONSTRAINT_SCHEMA = ?
            `,
            [schema]
          )
          .catch(() => [[] as RowDataPacket[]]),
        pool
          .query<RowDataPacket[]>(
            `
            SELECT CONSTRAINT_NAME, CHECK_CLAUSE
            FROM information_schema.CHECK_CONSTRAINTS
            WHERE CONSTRAINT_SCHEMA = ?
            `,
            [schema]
          )
          .catch(() => [[] as RowDataPacket[]]),
        pool
          .query<RowDataPacket[]>(
            `
            SELECT TABLE_NAME, INDEX_NAME, COLUMN_NAME, SEQ_IN_INDEX
            FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = ?
              AND NON_UNIQUE = 0
              AND INDEX_NAME <> 'PRIMARY'
            ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX
            `,
            [schema]
          )
          .catch(() => [[] as RowDataPacket[]])
      ])

    const schemaItem = allSchemas.find((s) => s.name === schema)
    const tables = schemaItem?.tables ?? []
    const viewDefMap = new Map(
      (viewsTuple[0] as RowDataPacket[]).map((r) => [
        String(r.TABLE_NAME),
        r.VIEW_DEFINITION ? String(r.VIEW_DEFINITION) : null
      ])
    )
    const views: ViewInfo[] = tables
      .filter((t) => t.type === 'view')
      .map((t) => ({
        schema: t.schema,
        name: t.name,
        definition: viewDefMap.get(t.name) ?? null,
        columns: t.columns ?? []
      }))

    const fkRuleMap = new Map<string, { updateRule?: string; deleteRule?: string }>()
    for (const r of fkRefsTuple[0] as RowDataPacket[]) {
      fkRuleMap.set(`${String(r.TABLE_NAME)}\0${String(r.CONSTRAINT_NAME)}`, {
        updateRule: r.UPDATE_RULE ? String(r.UPDATE_RULE) : undefined,
        deleteRule: r.DELETE_RULE ? String(r.DELETE_RULE) : undefined
      })
    }
    const checkMap = new Map<string, string>()
    for (const r of checkTuple[0] as RowDataPacket[]) {
      if (r.CHECK_CLAUSE) {
        checkMap.set(String(r.CONSTRAINT_NAME), String(r.CHECK_CLAUSE))
      }
    }

    const grouped = new Map<string, ConstraintInfo>()
    for (const r of constraintsTuple[0] as RowDataPacket[]) {
      const tableName = String(r.TABLE_NAME)
      const name = String(r.CONSTRAINT_NAME)
      const type = String(r.CONSTRAINT_TYPE) as ConstraintType
      const key = `${tableName}\0${name}\0${type}`
      let entry = grouped.get(key)
      if (!entry) {
        const rules = fkRuleMap.get(`${tableName}\0${name}`)
        entry = {
          name,
          schema,
          table: tableName,
          type,
          columns: [],
          foreignSchema: r.REFERENCED_TABLE_SCHEMA ? String(r.REFERENCED_TABLE_SCHEMA) : undefined,
          foreignTable: r.REFERENCED_TABLE_NAME ? String(r.REFERENCED_TABLE_NAME) : undefined,
          foreignColumns: r.REFERENCED_COLUMN_NAME ? [] : undefined,
          updateRule: rules?.updateRule,
          deleteRule: rules?.deleteRule,
          definition: type === 'CHECK' ? checkMap.get(name) : undefined
        }
        grouped.set(key, entry)
      }
      if (r.COLUMN_NAME) {
        const col = String(r.COLUMN_NAME)
        if (!entry.columns.includes(col)) entry.columns.push(col)
      }
      if (r.REFERENCED_COLUMN_NAME) {
        if (!entry.foreignColumns) entry.foreignColumns = []
        const fcol = String(r.REFERENCED_COLUMN_NAME)
        if (!entry.foreignColumns.includes(fcol)) entry.foreignColumns.push(fcol)
      }
    }

    // Also include unique indexes not already listed in TABLE_CONSTRAINTS
    const existingUniqueNames = new Set(
      Array.from(grouped.values())
        .filter((c) => c.type === 'UNIQUE')
        .map((c) => `${c.table}\0${c.name}`)
    )
    const idxGroups = new Map<string, ConstraintInfo>()
    for (const r of uniqueIdxTuple[0] as RowDataPacket[]) {
      const tableName = String(r.TABLE_NAME)
      const idxName = String(r.INDEX_NAME)
      const key = `${tableName}\0${idxName}`
      if (existingUniqueNames.has(key)) continue
      let entry = idxGroups.get(key)
      if (!entry) {
        entry = {
          name: idxName,
          schema,
          table: tableName,
          type: 'UNIQUE',
          columns: []
        }
        idxGroups.set(key, entry)
      }
      if (r.COLUMN_NAME) {
        const col = String(r.COLUMN_NAME)
        if (!entry.columns.includes(col)) entry.columns.push(col)
      }
    }

    return {
      schema,
      tables,
      views,
      constraints: [...Array.from(grouped.values()), ...Array.from(idxGroups.values())]
    }
  }

  async getDatabaseAdminInfo(): Promise<DatabaseAdminInfo> {
    const pool = this.ensurePool()
    let usedBytes = 0
    let engineFreeBytes = 0
    let tables: TableStorageItem[] = []

    try {
      const [rows] = await pool.query<RowDataPacket[]>(`
        SELECT
          TABLE_SCHEMA,
          TABLE_NAME,
          TABLE_ROWS,
          COALESCE(DATA_LENGTH, 0) AS data_bytes,
          COALESCE(INDEX_LENGTH, 0) AS index_bytes,
          COALESCE(DATA_FREE, 0) AS data_free
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
        ORDER BY (COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0)) DESC
        LIMIT 100
      `)
      for (const r of rows) {
        const dataBytes = Number(r.data_bytes ?? 0)
        const indexBytes = Number(r.index_bytes ?? 0)
        const totalBytes = dataBytes + indexBytes
        usedBytes += totalBytes
        engineFreeBytes += Number(r.data_free ?? 0)
        tables.push({
          schema: String(r.TABLE_SCHEMA),
          name: String(r.TABLE_NAME),
          rowEstimate:
            r.TABLE_ROWS !== null && r.TABLE_ROWS !== undefined ? Number(r.TABLE_ROWS) : undefined,
          dataBytes,
          indexBytes,
          totalBytes
        })
      }
    } catch {
      // ignore
    }

    let freeBytes: number | null = null
    let totalCapacityBytes: number | null = null
    let freeSource: 'local_disk' | 'engine_free' | 'remote_unknown' = 'remote_unknown'

    if (isLocalHost(this.config.host)) {
      const disk = getLocalDiskSpace(process.cwd())
      if (disk) {
        freeBytes = disk.freeBytes
        totalCapacityBytes = disk.totalCapacityBytes
        freeSource = 'local_disk'
      }
    } else if (engineFreeBytes > 0) {
      freeBytes = engineFreeBytes
      freeSource = 'engine_free'
    }

    let roles: DatabaseRoleInfo[] = []
    try {
      const [roleRows] = await pool.query<RowDataPacket[]>(`
        SELECT User, Host, Super_priv, Create_priv, Grant_priv
        FROM mysql.user
        ORDER BY User, Host
      `)
      roles = roleRows.map((r) => ({
        name: `${String(r.User)}@${String(r.Host)}`,
        isSuperuser: String(r.Super_priv) === 'Y',
        canLogin: true,
        canCreateDb: String(r.Create_priv) === 'Y',
        canCreateRole: String(r.Grant_priv) === 'Y',
        memberOf: [],
        isSystem: ['mysql.sys', 'mysql.session', 'mysql.infoschema'].includes(String(r.User))
      }))
    } catch {
      try {
        const [curRows] = await pool.query<RowDataPacket[]>('SELECT CURRENT_USER() AS cur_user')
        if (curRows[0]?.cur_user) {
          roles = [
            {
              name: String(curRows[0].cur_user),
              isSuperuser: false,
              canLogin: true,
              canCreateDb: false,
              canCreateRole: false,
              memberOf: []
            }
          ]
        }
      } catch {
        // ignore
      }
    }

    const events: DatabaseAutoEventInfo[] = []
    let schedulerNote: string | undefined
    try {
      const [schedRows] = await pool.query<RowDataPacket[]>('SELECT @@event_scheduler AS status')
      const status = String(schedRows[0]?.status ?? 'UNKNOWN')
      schedulerNote = `MySQL event_scheduler: ${status}`
    } catch {
      // ignore
    }

    try {
      const [evtRows] = await pool.query<RowDataPacket[]>(`
        SELECT EVENT_SCHEMA, EVENT_NAME, EVENT_TYPE, INTERVAL_VALUE, INTERVAL_FIELD, EXECUTE_AT, STATUS, EVENT_DEFINITION
        FROM information_schema.EVENTS
        ORDER BY EVENT_SCHEMA, EVENT_NAME
      `)
      for (const r of evtRows) {
        const schedule =
          String(r.EVENT_TYPE) === 'RECURRING'
            ? `EVERY ${String(r.INTERVAL_VALUE ?? '')} ${String(r.INTERVAL_FIELD ?? '')}`.trim()
            : `AT ${String(r.EXECUTE_AT ?? '')}`.trim()
        events.push({
          name: String(r.EVENT_NAME),
          kind: 'scheduled_event',
          schema: String(r.EVENT_SCHEMA),
          timingOrSchedule: schedule,
          event: String(r.EVENT_TYPE),
          enabled: String(r.STATUS).toUpperCase() === 'ENABLED',
          definition: r.EVENT_DEFINITION ? String(r.EVENT_DEFINITION) : null
        })
      }
    } catch {
      // ignore
    }

    try {
      const [trgRows] = await pool.query<RowDataPacket[]>(`
        SELECT TRIGGER_SCHEMA, TRIGGER_NAME, EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_STATEMENT
        FROM information_schema.TRIGGERS
        ORDER BY TRIGGER_SCHEMA, TRIGGER_NAME
      `)
      for (const r of trgRows) {
        events.push({
          name: String(r.TRIGGER_NAME),
          kind: 'trigger',
          schema: String(r.TRIGGER_SCHEMA),
          target: `${String(r.TRIGGER_SCHEMA)}.${String(r.EVENT_OBJECT_TABLE)}`,
          timingOrSchedule: String(r.ACTION_TIMING),
          event: String(r.EVENT_MANIPULATION),
          enabled: true,
          definition: r.ACTION_STATEMENT ? String(r.ACTION_STATEMENT) : null
        })
      }
    } catch {
      // ignore
    }

    return {
      storage: {
        databaseName: this.config.database ?? 'mysql',
        usedBytes,
        freeBytes,
        totalCapacityBytes,
        freeSource,
        tables
      },
      roles,
      events,
      schedulerNote
    }
  }
}
