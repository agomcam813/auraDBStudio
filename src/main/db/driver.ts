import fs from 'fs'
import path from 'path'
import type {
  ColumnMeta,
  CommitMutationsResult,
  ConnectionTestResult,
  DatabaseAdminInfo,
  DbDialect,
  QueryResult,
  SchemaDetails,
  SchemaItem,
  TableDataRequest,
  TableMutation
} from '@shared/types'

export interface DatabaseDriver {
  readonly dialect: DbDialect
  connect(): Promise<ConnectionTestResult>
  disconnect(): Promise<void>
  testConnection(): Promise<ConnectionTestResult>
  getSchemas(): Promise<SchemaItem[]>
  getSchemaDetails(schema: string): Promise<SchemaDetails>
  getDatabaseAdminInfo(): Promise<DatabaseAdminInfo>
  getColumns(schema: string, table: string): Promise<ColumnMeta[]>
  getTableData(req: TableDataRequest): Promise<QueryResult>
  executeQuery(sql: string): Promise<QueryResult>
  commitMutations(
    schema: string,
    table: string,
    mutations: TableMutation[]
  ): Promise<CommitMutationsResult>
}

export function isLocalHost(host?: string): boolean {
  if (!host) return true
  const h = host.trim().toLowerCase()
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0'
}

export function getLocalDiskSpace(
  targetPath?: string
): { freeBytes: number; totalCapacityBytes: number } | null {
  try {
    let candidate = targetPath ? path.resolve(targetPath) : process.cwd()
    if (!fs.existsSync(candidate)) {
      const parent = path.dirname(candidate)
      candidate = fs.existsSync(parent) ? parent : process.cwd()
    }
    const stat = fs.statfsSync(candidate)
    const blockSize = Number(stat.bsize)
    const freeBytes = Number(stat.bavail) * blockSize
    const totalCapacityBytes = Number(stat.blocks) * blockSize
    if (!Number.isFinite(freeBytes) || !Number.isFinite(totalCapacityBytes)) {
      return null
    }
    return { freeBytes, totalCapacityBytes }
  } catch {
    return null
  }
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER)
const BINARY_PREVIEW_BYTES = 32

function formatBinaryPreview(bytes: Uint8Array): string {
  const slice = bytes.subarray(0, BINARY_PREVIEW_BYTES)
  let hex = ''
  for (let i = 0; i < slice.length; i += 1) {
    hex += slice[i].toString(16).padStart(2, '0')
  }
  if (bytes.length > BINARY_PREVIEW_BYTES) {
    return `0x${hex}... (${bytes.length} bytes)`
  }
  return `0x${hex}`
}

function serializeValueInternal(val: unknown, seen: WeakSet<object>): unknown {
  if (val === null || val === undefined) return null

  const t = typeof val
  if (t === 'string' || t === 'boolean' || t === 'number') {
    return val
  }
  if (t === 'bigint') {
    const b = val as bigint
    if (b >= MIN_SAFE_BIGINT && b <= MAX_SAFE_BIGINT) {
      return Number(b)
    }
    return b.toString()
  }
  if (t === 'symbol' || t === 'function') {
    return String(val)
  }

  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString()
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(val)) {
    return formatBinaryPreview(val)
  }
  if (val instanceof Uint8Array) {
    return formatBinaryPreview(val)
  }
  if (val instanceof ArrayBuffer) {
    return formatBinaryPreview(new Uint8Array(val))
  }
  if (ArrayBuffer.isView(val)) {
    return formatBinaryPreview(new Uint8Array(val.buffer, val.byteOffset, val.byteLength))
  }

  const obj = val as object
  if (seen.has(obj)) return '[Circular]'
  seen.add(obj)

  if (Array.isArray(val)) {
    return val.map((item) => serializeValueInternal(item, seen))
  }

  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = serializeValueInternal(v, seen)
  }
  return out
}

export function serializeCellValue(val: unknown): unknown {
  return serializeValueInternal(val, new WeakSet<object>())
}

export function serializeRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const serialized: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(row)) {
      serialized[key] = serializeCellValue(value)
    }
    return serialized
  })
}

function stripLeadingSqlComments(sql: string): string {
  let s = sql.trimStart()
  while (s.length > 0) {
    if (s.startsWith('--')) {
      const nl = s.indexOf('\n')
      s = nl === -1 ? '' : s.slice(nl + 1).trimStart()
    } else if (s.startsWith('/*')) {
      const end = s.indexOf('*/')
      s = end === -1 ? '' : s.slice(end + 2).trimStart()
    } else {
      break
    }
  }
  return s
}

export function isEditableSelectSql(sql: string): boolean {
  const cleaned = stripLeadingSqlComments(sql)
  return /^(SELECT|WITH)\b/i.test(cleaned)
}

export function isMutatingSql(sql: string): boolean {
  const cleaned = stripLeadingSqlComments(sql)
  return /^(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|REPLACE|TRUNCATE|VACUUM|PRAGMA\s+\w+\s*=)/i.test(
    cleaned
  )
}

export function formatError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}
