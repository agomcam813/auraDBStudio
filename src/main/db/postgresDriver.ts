import { Client, Pool, type PoolConfig, type QueryResult as PgQueryResult } from 'pg'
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

function buildPgConfig(conn: Partial<ConnectionConfig>): PoolConfig {
  return {
    host: conn.host || 'localhost',
    port: conn.port || 5432,
    user: conn.user || undefined,
    password: conn.password || undefined,
    database: conn.database || 'postgres',
    ssl: conn.ssl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 10000
  }
}

export class PostgresDriver implements DatabaseDriver {
  readonly dialect = 'postgres' as const
  private readonly config: Partial<ConnectionConfig>
  private pool: Pool | null = null

  constructor(config: Partial<ConnectionConfig>) {
    this.config = config
  }

  private ensurePool(): Pool {
    if (!this.pool) {
      this.pool = new Pool(buildPgConfig(this.config))
    }
    return this.pool
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = performance.now()
    const client = new Client(buildPgConfig(this.config))
    try {
      await client.connect()
      const res = await client.query<{ version: string }>('SELECT version() AS version')
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: res.rows[0]?.version
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    } finally {
      await client.end().catch(() => {})
    }
  }

  async connect(): Promise<ConnectionTestResult> {
    const start = performance.now()
    try {
      const pool = this.ensurePool()
      const res = await pool.query<{ version: string }>('SELECT version() AS version')
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: res.rows[0]?.version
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
    const [tablesRes, colsRes, pkRes] = await Promise.all([
      pool.query<{
        table_schema: string
        table_name: string
        table_type: string
        estimated_rows: string | number | null
      }>(`
        SELECT
          t.table_schema,
          t.table_name,
          t.table_type,
          CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint ELSE NULL END AS estimated_rows
        FROM information_schema.tables t
        LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = t.table_schema
        LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = t.table_name
        WHERE t.table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY t.table_schema, t.table_name
      `),
      pool.query<{
        table_schema: string
        table_name: string
        column_name: string
        data_type: string
        udt_name: string
        is_nullable: string
      }>(`
        SELECT table_schema, table_name, column_name, data_type, udt_name, is_nullable
        FROM information_schema.columns
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name, ordinal_position
      `),
      pool.query<{
        table_schema: string
        table_name: string
        column_name: string
      }>(`
        SELECT kcu.table_schema, kcu.table_name, kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
         AND tc.table_name = kcu.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
      `)
    ])

    const pkSet = new Set(
      pkRes.rows.map((r) => `${r.table_schema}\0${r.table_name}\0${r.column_name}`)
    )
    const columnsMap = new Map<string, NonNullable<SchemaItem['tables'][number]['columns']>>()
    for (const col of colsRes.rows) {
      const key = `${col.table_schema}\0${col.table_name}`
      let list = columnsMap.get(key)
      if (!list) {
        list = []
        columnsMap.set(key, list)
      }
      list.push({
        name: col.column_name,
        dataType: col.data_type === 'USER-DEFINED' ? col.udt_name : col.data_type,
        isPrimaryKey: pkSet.has(`${key}\0${col.column_name}`),
        nullable: col.is_nullable === 'YES'
      })
    }

    const grouped = new Map<string, SchemaItem>()
    for (const row of tablesRes.rows) {
      let schema = grouped.get(row.table_schema)
      if (!schema) {
        schema = { name: row.table_schema, tables: [] }
        grouped.set(row.table_schema, schema)
      }
      schema.tables.push({
        schema: row.table_schema,
        name: row.table_name,
        type: row.table_type === 'VIEW' ? 'view' : 'table',
        estimatedRows: row.estimated_rows !== null ? Number(row.estimated_rows) : undefined,
        columns: columnsMap.get(`${row.table_schema}\0${row.table_name}`) ?? []
      })
    }

    return Array.from(grouped.values()).sort((a, b) => {
      if (a.name === 'public' && b.name !== 'public') return -1
      if (b.name === 'public' && a.name !== 'public') return 1
      return a.name.localeCompare(b.name)
    })
  }

  async getColumns(schema: string, table: string): Promise<ColumnMeta[]> {
    const pool = this.ensurePool()
    const [colRes, pkRes] = await Promise.all([
      pool.query<{
        column_name: string
        data_type: string
        udt_name: string
        is_nullable: string
        column_default: string | null
        is_identity: string | null
      }>(
        `
        SELECT column_name, data_type, udt_name, is_nullable, column_default, is_identity
        FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = $2
        ORDER BY ordinal_position
        `,
        [schema, table]
      ),
      pool.query<{ column_name: string }>(
        `
        SELECT kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
         AND tc.table_name = kcu.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema = $1
          AND tc.table_name = $2
        `,
        [schema, table]
      )
    ])

    const pkSet = new Set(pkRes.rows.map((r) => r.column_name))
    return colRes.rows.map((row) => {
      const dataType = row.data_type === 'USER-DEFINED' ? row.udt_name : row.data_type
      const isAutoIncrement =
        row.is_identity === 'YES' ||
        (typeof row.column_default === 'string' && row.column_default.startsWith('nextval('))
      return {
        name: row.column_name,
        dataType,
        nullable: row.is_nullable === 'YES',
        defaultValue: row.column_default,
        isPrimaryKey: pkSet.has(row.column_name),
        isAutoIncrement
      }
    })
  }

  async getTableData(req: TableDataRequest): Promise<QueryResult> {
    const pool = this.ensurePool()
    const { sql, countSql } = buildSelectQuery(req, 'postgres')
    const start = performance.now()
    try {
      const [columns, countRes, dataRes] = await Promise.all([
        this.getColumns(req.schema, req.table),
        pool.query<{ total: string }>(countSql),
        pool.query<Record<string, unknown>>(sql)
      ])
      const primaryKeys = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)
      const totalRows = countRes.rows[0]?.total !== undefined ? Number(countRes.rows[0].total) : 0
      return {
        columns,
        rows: serializeRows(dataRes.rows),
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
      const raw = (await pool.query(sql)) as PgQueryResult | PgQueryResult[]
      const res: PgQueryResult = Array.isArray(raw) ? raw[raw.length - 1] : raw
      const rows = Array.isArray(res.rows) ? (res.rows as Record<string, unknown>[]) : []
      const fields = Array.isArray(res.fields) ? res.fields : []
      const columns: ColumnMeta[] =
        fields.length > 0
          ? fields.map((f) => ({
              name: f.name,
              dataType: String(f.dataTypeID ?? 'unknown'),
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
        affectedRows: typeof res.rowCount === 'number' ? res.rowCount : undefined,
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
    const client = await pool.connect()
    const executedSql: string[] = []
    try {
      await client.query('BEGIN')
      let appliedCount = 0
      for (const mutation of mutations) {
        const { sql, params, previewSql } = buildMutationQuery(mutation, schema, table, 'postgres')
        await client.query(sql, params)
        executedSql.push(previewSql)
        appliedCount += 1
      }
      await client.query('COMMIT')
      return {
        ok: true,
        appliedCount,
        executedSql,
        durationMs: Math.round(performance.now() - start)
      }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      return {
        ok: false,
        appliedCount: 0,
        executedSql,
        durationMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    } finally {
      client.release()
    }
  }

  private toStringArray(val: unknown): string[] {
    if (Array.isArray(val)) return val.map((v) => String(v))
    if (typeof val === 'string' && val.startsWith('{') && val.endsWith('}')) {
      const inner = val.slice(1, -1)
      if (!inner) return []
      return inner.split(',').map((s) => s.replace(/^"|"$/g, '').replace(/""/g, '"'))
    }
    return []
  }

  private mapPgRule(code?: string | null): string | undefined {
    switch (code) {
      case 'a':
        return 'NO ACTION'
      case 'r':
        return 'RESTRICT'
      case 'c':
        return 'CASCADE'
      case 'n':
        return 'SET NULL'
      case 'd':
        return 'SET DEFAULT'
      default:
        return undefined
    }
  }

  async getSchemaDetails(schema: string): Promise<SchemaDetails> {
    const pool = this.ensurePool()
    const [allSchemas, viewsRes, constraintsRes, uniqueIndexesRes] = await Promise.all([
      this.getSchemas(),
      pool
        .query<{ viewname: string; definition: string | null }>(
          `SELECT viewname, definition FROM pg_catalog.pg_views WHERE schemaname = $1 ORDER BY viewname`,
          [schema]
        )
        .catch(() => ({ rows: [] as Array<{ viewname: string; definition: string | null }> })),
      pool
        .query<{
          constraint_name: string
          table_name: string
          contype: string
          columns: string[] | string
          foreign_schema: string | null
          foreign_table: string | null
          foreign_columns: string[] | string | null
          update_code: string | null
          delete_code: string | null
          definition: string | null
        }>(
          `
          SELECT
            con.conname AS constraint_name,
            rel.relname AS table_name,
            con.contype::text AS contype,
            ARRAY(
              SELECT att.attname::text
              FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_catalog.pg_attribute att
                ON att.attrelid = con.conrelid AND att.attnum = k.attnum
              ORDER BY k.ord
            ) AS columns,
            fns.nspname AS foreign_schema,
            frel.relname AS foreign_table,
            CASE WHEN con.confkey IS NOT NULL THEN
              ARRAY(
                SELECT fatt.attname::text
                FROM unnest(con.confkey) WITH ORDINALITY AS fk(attnum, ord)
                JOIN pg_catalog.pg_attribute fatt
                  ON fatt.attrelid = con.confrelid AND fatt.attnum = fk.attnum
                ORDER BY fk.ord
              )
            ELSE NULL END AS foreign_columns,
            con.confupdtype::text AS update_code,
            con.confdeltype::text AS delete_code,
            pg_catalog.pg_get_constraintdef(con.oid, true) AS definition
          FROM pg_catalog.pg_constraint con
          JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
          JOIN pg_catalog.pg_namespace ns ON ns.oid = rel.relnamespace
          LEFT JOIN pg_catalog.pg_class frel ON frel.oid = con.confrelid
          LEFT JOIN pg_catalog.pg_namespace fns ON fns.oid = frel.relnamespace
          WHERE ns.nspname = $1
            AND con.contype IN ('p', 'f', 'u', 'c')
          ORDER BY rel.relname, con.contype, con.conname
          `,
          [schema]
        )
        .catch(() => ({
          rows: [] as Array<{
            constraint_name: string
            table_name: string
            contype: string
            columns: string[] | string
            foreign_schema: string | null
            foreign_table: string | null
            foreign_columns: string[] | string | null
            update_code: string | null
            delete_code: string | null
            definition: string | null
          }>
        })),
      pool
        .query<{
          index_name: string
          table_name: string
          columns: string[] | string
          is_partial: boolean
          definition: string | null
        }>(
          `
          SELECT
            idx.relname AS index_name,
            tbl.relname AS table_name,
            ARRAY(
              SELECT att.attname::text
              FROM unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_catalog.pg_attribute att
                ON att.attrelid = tbl.oid AND att.attnum = k.attnum
              WHERE k.ord <= ix.indnkeyatts
                AND k.attnum > 0
              ORDER BY k.ord
            ) AS columns,
            (ix.indpred IS NOT NULL) AS is_partial,
            pg_catalog.pg_get_indexdef(ix.indexrelid) AS definition
          FROM pg_catalog.pg_index ix
          JOIN pg_catalog.pg_class idx ON idx.oid = ix.indexrelid
          JOIN pg_catalog.pg_class tbl ON tbl.oid = ix.indrelid
          JOIN pg_catalog.pg_namespace ns ON ns.oid = tbl.relnamespace
          WHERE ns.nspname = $1
            AND ix.indisunique = true
            AND ix.indisprimary = false
            AND NOT EXISTS (
              SELECT 1 FROM pg_catalog.pg_constraint con
              WHERE con.conindid = ix.indexrelid
            )
          ORDER BY tbl.relname, idx.relname
          `,
          [schema]
        )
        .catch(() => ({
          rows: [] as Array<{
            index_name: string
            table_name: string
            columns: string[] | string
            is_partial: boolean
            definition: string | null
          }>
        }))
    ])

    const schemaItem = allSchemas.find((s) => s.name === schema)
    const tables = schemaItem?.tables ?? []
    const viewDefMap = new Map(viewsRes.rows.map((r) => [r.viewname, r.definition]))

    const views: ViewInfo[] = tables
      .filter((t) => t.type === 'view')
      .map((t) => ({
        schema: t.schema,
        name: t.name,
        definition: viewDefMap.get(t.name) ?? null,
        columns: t.columns ?? []
      }))

    const typeMap: Record<string, ConstraintType> = {
      p: 'PRIMARY KEY',
      f: 'FOREIGN KEY',
      u: 'UNIQUE',
      c: 'CHECK'
    }

    const constraints: ConstraintInfo[] = constraintsRes.rows.map((row) => ({
      name: row.constraint_name,
      schema,
      table: row.table_name,
      type: typeMap[row.contype] ?? 'CHECK',
      columns: this.toStringArray(row.columns),
      foreignSchema: row.foreign_schema ?? undefined,
      foreignTable: row.foreign_table ?? undefined,
      foreignColumns: row.foreign_columns ? this.toStringArray(row.foreign_columns) : undefined,
      updateRule: row.contype === 'f' ? this.mapPgRule(row.update_code) : undefined,
      deleteRule: row.contype === 'f' ? this.mapPgRule(row.delete_code) : undefined,
      definition: row.definition ?? undefined
    }))

    for (const idxRow of uniqueIndexesRes.rows) {
      const idxCols = this.toStringArray(idxRow.columns)
      if (idxCols.length === 0) continue
      constraints.push({
        name: idxRow.index_name,
        schema,
        table: idxRow.table_name,
        type: 'UNIQUE',
        columns: idxCols,
        definition: idxRow.definition ?? undefined,
        isPartial: Boolean(idxRow.is_partial)
      })
    }

    return { schema, tables, views, constraints }
  }

  async getDatabaseAdminInfo(): Promise<DatabaseAdminInfo> {
    const pool = this.ensurePool()

    // 1. Storage
    let usedBytes = 0
    let tablespaceName: string | undefined
    let storageTables: TableStorageItem[] = []
    let freeBytes: number | null = null
    let totalCapacityBytes: number | null = null
    let freeSource: 'local_disk' | 'engine_free' | 'remote_unknown' = 'remote_unknown'

    try {
      const sizeRes = await pool.query<{
        db_name: string
        used_bytes: string
        tablespace_name: string | null
      }>(`
        SELECT
          current_database() AS db_name,
          pg_database_size(current_database())::bigint::text AS used_bytes,
          (
            SELECT ts.spcname
            FROM pg_catalog.pg_database d
            JOIN pg_catalog.pg_tablespace ts ON ts.oid = d.dattablespace
            WHERE d.datname = current_database()
            LIMIT 1
          ) AS tablespace_name
      `)
      usedBytes = Number(sizeRes.rows[0]?.used_bytes ?? 0)
      tablespaceName = sizeRes.rows[0]?.tablespace_name ?? undefined
    } catch {
      // ignore if restricted
    }

    try {
      const tblSizeRes = await pool.query<{
        schema_name: string
        table_name: string
        row_estimate: string | null
        data_bytes: string
        index_bytes: string
        total_bytes: string
      }>(`
        SELECT
          n.nspname AS schema_name,
          c.relname AS table_name,
          CASE WHEN c.reltuples >= 0 THEN c.reltuples::bigint::text ELSE NULL END AS row_estimate,
          pg_table_size(c.oid)::bigint::text AS data_bytes,
          pg_indexes_size(c.oid)::bigint::text AS index_bytes,
          pg_total_relation_size(c.oid)::bigint::text AS total_bytes
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p', 'm')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY pg_total_relation_size(c.oid) DESC
        LIMIT 100
      `)
      storageTables = tblSizeRes.rows.map((r) => ({
        schema: r.schema_name,
        name: r.table_name,
        rowEstimate: r.row_estimate !== null ? Number(r.row_estimate) : undefined,
        dataBytes: Number(r.data_bytes ?? 0),
        indexBytes: Number(r.index_bytes ?? 0),
        totalBytes: Number(r.total_bytes ?? 0)
      }))
    } catch {
      // ignore if restricted
    }

    if (isLocalHost(this.config.host)) {
      let dataDir: string | undefined
      try {
        const dirRes = await pool.query<{ data_directory: string }>('SHOW data_directory')
        dataDir = dirRes.rows[0]?.data_directory
      } catch {
        dataDir = undefined
      }
      const disk = getLocalDiskSpace(dataDir || process.cwd())
      if (disk) {
        freeBytes = disk.freeBytes
        totalCapacityBytes = disk.totalCapacityBytes
        freeSource = 'local_disk'
      }
    }

    // 2. Roles
    let roles: DatabaseRoleInfo[] = []
    try {
      const rolesRes = await pool.query<{
        rolname: string
        rolsuper: boolean
        rolcanlogin: boolean
        rolcreatedb: boolean
        rolcreaterole: boolean
        rolconnlimit: number
        rolvaliduntil: Date | string | null
        member_of: string[] | string
      }>(`
        SELECT
          r.rolname,
          r.rolsuper,
          r.rolcanlogin,
          r.rolcreatedb,
          r.rolcreaterole,
          r.rolconnlimit,
          r.rolvaliduntil,
          ARRAY(
            SELECT m.rolname::text
            FROM pg_catalog.pg_auth_members am
            JOIN pg_catalog.pg_roles m ON m.oid = am.roleid
            WHERE am.member = r.oid
            ORDER BY m.rolname
          ) AS member_of
        FROM pg_catalog.pg_roles r
        ORDER BY r.rolname
      `)
      roles = rolesRes.rows.map((r) => ({
        name: r.rolname,
        isSuperuser: Boolean(r.rolsuper),
        canLogin: Boolean(r.rolcanlogin),
        canCreateDb: Boolean(r.rolcreatedb),
        canCreateRole: Boolean(r.rolcreaterole),
        connectionLimit: typeof r.rolconnlimit === 'number' ? r.rolconnlimit : undefined,
        validUntil: r.rolvaliduntil
          ? r.rolvaliduntil instanceof Date
            ? r.rolvaliduntil.toISOString()
            : String(r.rolvaliduntil)
          : null,
        memberOf: this.toStringArray(r.member_of),
        isSystem: r.rolname.startsWith('pg_')
      }))
    } catch {
      // ignore if restricted
    }

    // 3. Automatic Events (triggers, event triggers, pg_cron)
    const events: DatabaseAutoEventInfo[] = []
    let schedulerNote: string | undefined

    try {
      const trgRes = await pool.query<{
        trigger_name: string
        schema_name: string
        table_name: string
        enabled_code: string
        definition: string | null
      }>(`
        SELECT
          t.tgname AS trigger_name,
          n.nspname AS schema_name,
          c.relname AS table_name,
          t.tgenabled::text AS enabled_code,
          pg_catalog.pg_get_triggerdef(t.oid, true) AS definition
        FROM pg_catalog.pg_trigger t
        JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE NOT t.tgisinternal
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY n.nspname, c.relname, t.tgname
      `)
      for (const row of trgRes.rows) {
        const def = row.definition ?? ''
        const timingMatch = /\b(BEFORE|AFTER|INSTEAD OF)\b/i.exec(def)
        const eventsMatch = /\b(BEFORE|AFTER|INSTEAD OF)\s+(.+?)\s+ON\b/i.exec(def)
        events.push({
          name: row.trigger_name,
          kind: 'trigger',
          schema: row.schema_name,
          target: `${row.schema_name}.${row.table_name}`,
          timingOrSchedule: timingMatch ? timingMatch[1].toUpperCase() : 'TRIGGER',
          event: eventsMatch ? eventsMatch[2].toUpperCase() : 'EVENT',
          enabled: row.enabled_code !== 'D',
          definition: row.definition
        })
      }
    } catch {
      // ignore
    }

    try {
      const evtRes = await pool.query<{
        evtname: string
        evtevent: string
        evtenabled: string
        evttags: string[] | string | null
      }>(`
        SELECT evtname, evtevent, evtenabled::text AS evtenabled, evttags::text[] AS evttags
        FROM pg_catalog.pg_event_trigger
        ORDER BY evtname
      `)
      for (const row of evtRes.rows) {
        const tags = row.evttags ? this.toStringArray(row.evttags) : []
        events.push({
          name: row.evtname,
          kind: 'event_trigger',
          timingOrSchedule: 'DDL EVENT',
          event: tags.length > 0 ? `${row.evtevent} (${tags.join(', ')})` : row.evtevent,
          enabled: row.evtenabled !== 'D',
          definition: null
        })
      }
    } catch {
      // ignore
    }

    try {
      const extRes = await pool.query<{ installed: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') AS installed`
      )
      if (extRes.rows[0]?.installed) {
        try {
          const cronRes = await pool.query<{
            jobid: string | number
            jobname: string | null
            schedule: string
            command: string
            active: boolean
          }>('SELECT jobid, jobname, schedule, command, active FROM cron.job ORDER BY jobid')
          for (const job of cronRes.rows) {
            events.push({
              name: job.jobname || `cron_job_${job.jobid}`,
              kind: 'cron_job',
              timingOrSchedule: job.schedule,
              event: 'CRON',
              enabled: Boolean(job.active),
              definition: job.command
            })
          }
          schedulerNote = `pg_cron activo (${cronRes.rows.length} tareas programadas).`
        } catch {
          schedulerNote = 'Extensión pg_cron instalada pero sin permisos para leer cron.job.'
        }
      } else {
        schedulerNote =
          'Extensión pg_cron no instalada en esta BD. Se muestran triggers y event triggers.'
      }
    } catch {
      schedulerNote = 'No se pudo comprobar pg_cron. Se muestran los triggers disponibles.'
    }

    return {
      storage: {
        databaseName: this.config.database ?? 'postgres',
        usedBytes,
        freeBytes,
        totalCapacityBytes,
        freeSource,
        tablespaceName,
        tables: storageTables
      },
      roles,
      events,
      schedulerNote
    }
  }
}
