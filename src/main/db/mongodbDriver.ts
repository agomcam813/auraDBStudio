import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { MongoClient, ObjectId, type Db, type Document } from 'mongodb'
import type {
  ColumnMeta,
  CommitMutationsResult,
  ConnectionConfig,
  ConnectionTestResult,
  ConstraintInfo,
  DatabaseAdminInfo,
  QueryResult,
  SchemaDetails,
  SchemaItem,
  TableDataRequest,
  TableMutation,
  TableStorageItem
} from '@shared/types'
import {
  formatError,
  getLocalDiskSpace,
  isLocalHost,
  serializeRows,
  type DatabaseDriver
} from './driver'

type LocalNoSqlStore = Record<string, Array<Record<string, unknown>>>

function inferType(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) return 'array'
  if (value instanceof Date) return 'date'
  if (typeof value === 'object') return 'object'
  return typeof value
}

function inferColumnsFromDocs(docs: Array<Record<string, unknown>>): ColumnMeta[] {
  const seen = new Map<string, { types: Set<string>; nullable: boolean }>()
  for (const doc of docs) {
    for (const [key, val] of Object.entries(doc)) {
      let info = seen.get(key)
      if (!info) {
        info = { types: new Set(), nullable: false }
        seen.set(key, info)
      }
      if (val === null || val === undefined) {
        info.nullable = true
      } else {
        info.types.add(inferType(val))
      }
    }
  }
  const cols: ColumnMeta[] = []
  // Ensure _id appears first if present
  const keys = Array.from(seen.keys()).sort((a, b) => {
    if (a === '_id') return -1
    if (b === '_id') return 1
    return a.localeCompare(b)
  })
  for (const name of keys) {
    const info = seen.get(name)!
    const typeList = Array.from(info.types)
    cols.push({
      name,
      dataType: typeList.length > 0 ? typeList.join(' | ') : 'mixed',
      nullable: name === '_id' ? false : info.nullable || docs.some((d) => !(name in d)),
      defaultValue: null,
      isPrimaryKey: name === '_id'
    })
  }
  return cols
}

function matchSimpleFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    const val = doc[key]
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
      const ops = cond as Record<string, unknown>
      for (const [op, target] of Object.entries(ops)) {
        if (op === '$eq' && val !== target) return false
        if (op === '$ne' && val === target) return false
        if (op === '$gt' && !(Number(val) > Number(target))) return false
        if (op === '$gte' && !(Number(val) >= Number(target))) return false
        if (op === '$lt' && !(Number(val) < Number(target))) return false
        if (op === '$lte' && !(Number(val) <= Number(target))) return false
        if (op === '$in' && Array.isArray(target) && !target.includes(val)) return false
        if (op === '$regex') {
          const rx = new RegExp(String(target), String(ops.$options ?? 'i'))
          if (!rx.test(String(val ?? ''))) return false
        }
      }
    } else if (val !== cond) {
      return false
    }
  }
  return true
}

function parseFilterInput(raw?: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {}
  const parsed = JSON.parse(raw.trim()) as unknown
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('El filtro NoSQL debe ser un objeto JSON, p. ej. { "active": true }')
  }
  return parsed as Record<string, unknown>
}

function parseMongoCommand(
  raw: string,
  fallbackCollection: string
): { collection: string; filter: Record<string, unknown>; limit: number } {
  const trimmed = raw.trim()
  const shellMatch = /^db\.([a-zA-Z0-9_$-]+)\.find\s*\(\s*([\s\S]*?)\s*\)\s*;?$/i.exec(trimmed)
  if (shellMatch) {
    const collection = shellMatch[1]
    const filterStr = shellMatch[2].trim()
    const filter = filterStr ? parseFilterInput(filterStr) : {}
    return { collection, filter, limit: 100 }
  }
  const parsed = JSON.parse(trimmed) as Record<string, unknown>
  return {
    collection: typeof parsed.collection === 'string' ? parsed.collection : fallbackCollection,
    filter:
      parsed.filter && typeof parsed.filter === 'object' && !Array.isArray(parsed.filter)
        ? (parsed.filter as Record<string, unknown>)
        : {},
    limit: typeof parsed.limit === 'number' && parsed.limit > 0 ? parsed.limit : 100
  }
}

export function previewMongoMutations(mutations: TableMutation[], collection: string): string[] {
  return mutations.map((m) => {
    if (m.type === 'insert') {
      return `db.${collection}.insertOne(${JSON.stringify(m.values, null, 2)});`
    }
    if (m.type === 'update') {
      return `db.${collection}.updateOne(${JSON.stringify(m.primaryKeyValues)}, { "$set": ${JSON.stringify(m.changes)} });`
    }
    return `db.${collection}.deleteOne(${JSON.stringify(m.primaryKeyValues)});`
  })
}

function toMongoIdFilter(pkValues: Record<string, unknown>): Record<string, unknown> {
  const id = pkValues._id
  if (typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id)) {
    return { $or: [{ _id: new ObjectId(id) }, { _id: id }] }
  }
  return pkValues
}

function serializeMongoDoc(doc: Document): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(doc)) {
    if (v instanceof ObjectId) {
      out[k] = v.toHexString()
    } else if (v instanceof Date) {
      out[k] = v.toISOString()
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item instanceof ObjectId
          ? item.toHexString()
          : item && typeof item === 'object'
            ? serializeMongoDoc(item as Document)
            : item
      )
    } else if (v && typeof v === 'object' && !Buffer.isBuffer(v)) {
      out[k] = serializeMongoDoc(v as Document)
    } else {
      out[k] = v
    }
  }
  return serializeRows([out])[0]
}

export class MongodbDriver implements DatabaseDriver {
  readonly dialect = 'mongodb' as const
  private readonly config: Partial<ConnectionConfig>
  private readonly isLocalFileMode: boolean
  private readonly filePath: string
  private client: MongoClient | null = null
  private db: Db | null = null

  constructor(config: Partial<ConnectionConfig>) {
    this.config = config
    this.isLocalFileMode = Boolean(config.filePath && !config.connectionUri)
    this.filePath = config.filePath ?? ''
  }

  private resolveUri(): string {
    if (this.config.connectionUri && this.config.connectionUri.trim()) {
      return this.config.connectionUri.trim()
    }
    const host = this.config.host || 'localhost'
    const port = this.config.port || 27017
    const dbName = this.config.database || 'test'
    if (this.config.user) {
      const user = encodeURIComponent(this.config.user)
      const pass = encodeURIComponent(this.config.password || '')
      return `mongodb://${user}:${pass}@${host}:${port}/${dbName}`
    }
    return `mongodb://${host}:${port}/${dbName}`
  }

  private readLocalStore(): LocalNoSqlStore {
    if (!this.filePath || !fs.existsSync(this.filePath)) {
      return {}
    }
    const raw = fs.readFileSync(this.filePath, 'utf-8')
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return parsed as LocalNoSqlStore
  }

  private writeLocalStore(store: LocalNoSqlStore): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    fs.writeFileSync(this.filePath, JSON.stringify(store, null, 2), 'utf-8')
  }

  private async ensureServerDb(): Promise<Db> {
    if (this.db && this.client) return this.db
    const uri = this.resolveUri()
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000
    })
    await client.connect()
    this.client = client
    this.db = client.db(this.config.database || undefined)
    return this.db
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const start = performance.now()
    if (this.isLocalFileMode) {
      try {
        const store = this.readLocalStore()
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - start),
          serverVersion: `NoSQL JSON (${Object.keys(store).length} colecciones)`
        }
      } catch (err) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - start),
          error: formatError(err)
        }
      }
    }

    let tempClient: MongoClient | null = null
    try {
      tempClient = new MongoClient(this.resolveUri(), {
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000
      })
      await tempClient.connect()
      const db = tempClient.db(this.config.database || undefined)
      const info = await db.command({ buildInfo: 1 }).catch(() => ({ version: 'MongoDB' }))
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: `MongoDB ${String((info as Record<string, unknown>).version ?? '')}`.trim()
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        error: formatError(err)
      }
    } finally {
      await tempClient?.close().catch(() => {})
    }
  }

  async connect(): Promise<ConnectionTestResult> {
    const start = performance.now()
    if (this.isLocalFileMode) {
      try {
        const store = this.readLocalStore()
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - start),
          serverVersion: `NoSQL JSON (${Object.keys(store).length} colecciones)`
        }
      } catch (err) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - start),
          error: formatError(err)
        }
      }
    }

    try {
      const db = await this.ensureServerDb()
      const info = await db.command({ buildInfo: 1 }).catch(() => ({ version: 'MongoDB' }))
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        serverVersion: `MongoDB ${String((info as Record<string, unknown>).version ?? '')}`.trim()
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
    if (this.client) {
      const c = this.client
      this.client = null
      this.db = null
      await c.close().catch(() => {})
    }
  }

  async getSchemas(): Promise<SchemaItem[]> {
    const dbName = this.config.database || (this.isLocalFileMode ? path.basename(this.filePath) : 'nosql')

    if (this.isLocalFileMode) {
      const store = this.readLocalStore()
      return [
        {
          name: dbName,
          tables: Object.entries(store).map(([name, docs]) => ({
            schema: dbName,
            name,
            type: 'table',
            estimatedRows: docs.length,
            columns: inferColumnsFromDocs(docs.slice(0, 50)).map((c) => ({
              name: c.name,
              dataType: c.dataType,
              isPrimaryKey: c.isPrimaryKey,
              nullable: c.nullable
            }))
          }))
        }
      ]
    }

    const db = await this.ensureServerDb()
    const colInfos = await db.listCollections().toArray()
    const tables = await Promise.all(
      colInfos
        .filter((ci) => !ci.name.startsWith('system.'))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(async (ci) => {
          const col = db.collection(ci.name)
          const [count, sample] = await Promise.all([
            col.estimatedDocumentCount().catch(() => undefined),
            col.find({}).limit(25).toArray().catch(() => [] as Document[])
          ])
          const serialized = sample.map(serializeMongoDoc)
          return {
            schema: db.databaseName,
            name: ci.name,
            type: (ci.type === 'view' ? 'view' : 'table') as 'table' | 'view',
            estimatedRows: count,
            columns: inferColumnsFromDocs(serialized).map((c) => ({
              name: c.name,
              dataType: c.dataType,
              isPrimaryKey: c.isPrimaryKey,
              nullable: c.nullable
            }))
          }
        })
    )

    return [{ name: db.databaseName, tables }]
  }

  async getColumns(_schema: string, table: string): Promise<ColumnMeta[]> {
    if (this.isLocalFileMode) {
      const store = this.readLocalStore()
      return inferColumnsFromDocs((store[table] ?? []).slice(0, 50))
    }
    const db = await this.ensureServerDb()
    const sample = await db.collection(table).find({}).limit(30).toArray()
    return inferColumnsFromDocs(sample.map(serializeMongoDoc))
  }

  async getTableData(req: TableDataRequest): Promise<QueryResult> {
    const start = performance.now()
    const collection = req.table
    try {
      const filter = parseFilterInput(req.whereClause)

      if (this.isLocalFileMode) {
        const store = this.readLocalStore()
        const allDocs = (store[collection] ?? []).filter((d) => matchSimpleFilter(d, filter))
        if (req.sortColumn) {
          const dir = req.sortDir === 'DESC' ? -1 : 1
          const sortKey = req.sortColumn
          allDocs.sort((a, b) => {
            const av = a[sortKey]
            const bv = b[sortKey]
            if (av === bv) return 0
            if (av === undefined || av === null) return 1
            if (bv === undefined || bv === null) return -1
            return String(av).localeCompare(String(bv)) * dir
          })
        }
        const paged = allDocs.slice(req.offset, req.offset + req.limit)
        const cols = inferColumnsFromDocs(allDocs.slice(0, 50))
        return {
          columns: cols,
          rows: serializeRows(paged),
          totalRows: allDocs.length,
          durationMs: Math.round(performance.now() - start),
          sql: `db.${collection}.find(${JSON.stringify(filter)})`,
          primaryKeys: ['_id'],
          editable: true
        }
      }

      const db = await this.ensureServerDb()
      const col = db.collection(collection)
      const cursor = col.find(filter)
      if (req.sortColumn) {
        cursor.sort({ [req.sortColumn]: req.sortDir === 'DESC' ? -1 : 1 })
      }
      const [totalRows, docs] = await Promise.all([
        col.countDocuments(filter),
        cursor.skip(req.offset).limit(req.limit).toArray()
      ])
      const rows = docs.map(serializeMongoDoc)
      const cols = inferColumnsFromDocs(rows)
      return {
        columns: cols,
        rows,
        totalRows,
        durationMs: Math.round(performance.now() - start),
        sql: `db.${collection}.find(${JSON.stringify(filter)})`,
        primaryKeys: ['_id'],
        editable: true
      }
    } catch (err) {
      return {
        columns: [],
        rows: [],
        durationMs: Math.round(performance.now() - start),
        sql: `db.${collection}.find(${req.whereClause ?? '{}'})`,
        primaryKeys: ['_id'],
        editable: false,
        error: formatError(err)
      }
    }
  }

  async executeQuery(sql: string): Promise<QueryResult> {
    const start = performance.now()
    try {
      const schemas = await this.getSchemas()
      const fallback = schemas[0]?.tables[0]?.name ?? 'collection'
      const cmd = parseMongoCommand(sql, fallback)
      return await this.getTableData({
        connectionId: this.config.id ?? '',
        schema: schemas[0]?.name ?? 'nosql',
        table: cmd.collection,
        limit: cmd.limit,
        offset: 0,
        whereClause: JSON.stringify(cmd.filter)
      })
    } catch (err) {
      return {
        columns: [],
        rows: [],
        durationMs: Math.round(performance.now() - start),
        sql,
        primaryKeys: [],
        editable: false,
        error: `${formatError(err)} — Usa db.<colección>.find({ ... }) o un objeto JSON { "collection": "...", "filter": {} }`
      }
    }
  }

  async commitMutations(
    _schema: string,
    table: string,
    mutations: TableMutation[]
  ): Promise<CommitMutationsResult> {
    const start = performance.now()
    const executedSql = previewMongoMutations(mutations, table)

    if (this.isLocalFileMode) {
      try {
        const store = this.readLocalStore()
        const docs = [...(store[table] ?? [])]
        let appliedCount = 0

        for (const m of mutations) {
          if (m.type === 'insert') {
            const newDoc = { ...m.values }
            if (!newDoc._id) newDoc._id = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
            docs.push(newDoc)
            appliedCount += 1
          } else if (m.type === 'update') {
            const idx = docs.findIndex((d) => String(d._id) === String(m.primaryKeyValues._id))
            if (idx >= 0) {
              docs[idx] = { ...docs[idx], ...m.changes }
              appliedCount += 1
            }
          } else if (m.type === 'delete') {
            const idx = docs.findIndex((d) => String(d._id) === String(m.primaryKeyValues._id))
            if (idx >= 0) {
              docs.splice(idx, 1)
              appliedCount += 1
            }
          }
        }

        store[table] = docs
        this.writeLocalStore(store)
        return {
          ok: true,
          appliedCount,
          executedSql,
          durationMs: Math.round(performance.now() - start)
        }
      } catch (err) {
        return {
          ok: false,
          appliedCount: 0,
          executedSql,
          durationMs: Math.round(performance.now() - start),
          error: formatError(err)
        }
      }
    }

    try {
      const db = await this.ensureServerDb()
      const col = db.collection(table)
      let appliedCount = 0
      for (const m of mutations) {
        if (m.type === 'insert') {
          const doc = { ...m.values }
          if (doc._id === null || doc._id === '') delete doc._id
          await col.insertOne(doc as Document)
          appliedCount += 1
        } else if (m.type === 'update') {
          const filter = toMongoIdFilter(m.primaryKeyValues)
          const res = await col.updateOne(filter, { $set: m.changes })
          appliedCount += res.matchedCount
        } else if (m.type === 'delete') {
          const filter = toMongoIdFilter(m.primaryKeyValues)
          const res = await col.deleteOne(filter)
          appliedCount += res.deletedCount
        }
      }
      return {
        ok: true,
        appliedCount,
        executedSql,
        durationMs: Math.round(performance.now() - start)
      }
    } catch (err) {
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
    const allSchemas = await this.getSchemas()
    const item = allSchemas.find((s) => s.name === schema) ?? allSchemas[0]
    const tables = item?.tables ?? []
    const constraints: ConstraintInfo[] = []

    if (this.isLocalFileMode) {
      for (const tbl of tables) {
        constraints.push({
          name: `pk_${tbl.name}__id`,
          schema: tbl.schema,
          table: tbl.name,
          type: 'PRIMARY KEY',
          columns: ['_id']
        })
      }
    } else {
      const db = await this.ensureServerDb()
      for (const tbl of tables) {
        constraints.push({
          name: `pk_${tbl.name}__id`,
          schema: tbl.schema,
          table: tbl.name,
          type: 'PRIMARY KEY',
          columns: ['_id']
        })
        try {
          const indexes = await db.collection(tbl.name).indexes()
          for (const idx of indexes) {
            if (idx.unique && idx.name !== '_id_') {
              constraints.push({
                name: String(idx.name),
                schema: tbl.schema,
                table: tbl.name,
                type: 'UNIQUE',
                columns: Object.keys(idx.key ?? {})
              })
            }
          }
        } catch {
          // ignore
        }
      }
    }

    return {
      schema: item?.name ?? schema,
      tables,
      views: [],
      constraints
    }
  }

  async getDatabaseAdminInfo(): Promise<DatabaseAdminInfo> {
    if (this.isLocalFileMode) {
      const store = this.readLocalStore()
      const usedBytes = fs.existsSync(this.filePath) ? fs.statSync(this.filePath).size : 0
      const disk = getLocalDiskSpace(path.dirname(this.filePath))
      const tables: TableStorageItem[] = Object.entries(store).map(([name, docs]) => {
        const size = Buffer.byteLength(JSON.stringify(docs), 'utf-8')
        return {
          schema: path.basename(this.filePath),
          name,
          rowEstimate: docs.length,
          dataBytes: size,
          indexBytes: 0,
          totalBytes: size
        }
      })
      return {
        storage: {
          databaseName: path.basename(this.filePath),
          usedBytes,
          freeBytes: disk?.freeBytes ?? null,
          totalCapacityBytes: disk?.totalCapacityBytes ?? null,
          freeSource: disk ? 'local_disk' : 'remote_unknown',
          tables
        },
        roles: [
          {
            name: 'local_nosql_user',
            isSuperuser: true,
            canLogin: true,
            canCreateDb: true,
            canCreateRole: false,
            memberOf: []
          }
        ],
        events: [],
        schedulerNote: 'Colección NoSQL local en formato JSON. Los documentos admiten edición directa y vista previa de colores anidados.'
      }
    }

    const db = await this.ensureServerDb()
    const stats = await db.stats().catch(() => ({ dataSize: 0, indexSize: 0 }))
    const schemas = await this.getSchemas()
    const tables: TableStorageItem[] = (schemas[0]?.tables ?? []).map((t) => ({
      schema: t.schema,
      name: t.name,
      rowEstimate: t.estimatedRows,
      dataBytes: 0,
      indexBytes: 0,
      totalBytes: 0
    }))
    const disk = isLocalHost(this.config.host) ? getLocalDiskSpace(process.cwd()) : null

    return {
      storage: {
        databaseName: db.databaseName,
        usedBytes: Number((stats as Record<string, unknown>).dataSize ?? 0) + Number((stats as Record<string, unknown>).indexSize ?? 0),
        freeBytes: disk?.freeBytes ?? null,
        totalCapacityBytes: disk?.totalCapacityBytes ?? null,
        freeSource: disk ? 'local_disk' : 'remote_unknown',
        tables
      },
      roles: [],
      events: [],
      schedulerNote: 'MongoDB: la visualización de roles avanzados y Change Streams requiere privilegios administrativos.'
    }
  }
}
