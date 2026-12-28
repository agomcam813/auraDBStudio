export type DbDialect = 'postgres' | 'mysql' | 'sqlite' | 'mongodb'

export interface ConnectionConfig {
  id: string
  name: string
  dialect: DbDialect
  colorTag?: string
  host?: string
  port?: number
  user?: string
  password?: string
  database: string
  ssl?: boolean
  filePath?: string
  connectionUri?: string
  isDemo?: boolean
  createdAt: string
}

export interface ConnectionTestResult {
  ok: boolean
  latencyMs: number
  serverVersion?: string
  error?: string
}

export interface TableColumnSummary {
  name: string
  dataType: string
  isPrimaryKey?: boolean
  nullable?: boolean
}

export interface TableItem {
  schema: string
  name: string
  type: 'table' | 'view'
  estimatedRows?: number
  columns?: TableColumnSummary[]
}

export interface SchemaItem {
  name: string
  tables: TableItem[]
}

export interface ColumnMeta {
  name: string
  dataType: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isAutoIncrement?: boolean
  comment?: string
}

export interface TableDataRequest {
  connectionId: string
  schema: string
  table: string
  limit: number
  offset: number
  sortColumn?: string
  sortDir?: 'ASC' | 'DESC'
  whereClause?: string
}

export interface QueryResult {
  columns: ColumnMeta[]
  rows: Record<string, unknown>[]
  totalRows?: number
  affectedRows?: number
  durationMs: number
  sql: string
  primaryKeys: string[]
  editable: boolean
  error?: string
}

export interface RowUpdateMutation {
  type: 'update'
  primaryKeyValues: Record<string, unknown>
  changes: Record<string, unknown>
}

export interface RowInsertMutation {
  type: 'insert'
  values: Record<string, unknown>
}

export interface RowDeleteMutation {
  type: 'delete'
  primaryKeyValues: Record<string, unknown>
}

export type TableMutation = RowUpdateMutation | RowInsertMutation | RowDeleteMutation

export interface CommitMutationsRequest {
  connectionId: string
  schema: string
  table: string
  mutations: TableMutation[]
}

export interface CommitMutationsResult {
  ok: boolean
  appliedCount: number
  executedSql: string[]
  durationMs: number
  error?: string
}

export type ConstraintType = 'PRIMARY KEY' | 'FOREIGN KEY' | 'UNIQUE' | 'CHECK'

export interface ConstraintInfo {
  name: string
  schema: string
  table: string
  type: ConstraintType
  columns: string[]
  foreignSchema?: string
  foreignTable?: string
  foreignColumns?: string[]
  updateRule?: string
  deleteRule?: string
  definition?: string
  isPartial?: boolean
}

export interface ViewInfo {
  schema: string
  name: string
  definition: string | null
  columns: TableColumnSummary[]
}

export interface SchemaDetails {
  schema: string
  tables: TableItem[]
  views: ViewInfo[]
  constraints: ConstraintInfo[]
}

export interface TableStorageItem {
  schema: string
  name: string
  rowEstimate?: number
  dataBytes: number
  indexBytes: number
  totalBytes: number
}

export interface DatabaseStorageInfo {
  databaseName: string
  usedBytes: number
  freeBytes: number | null
  totalCapacityBytes: number | null
  freeSource: 'local_disk' | 'engine_free' | 'remote_unknown'
  tablespaceName?: string
  tables: TableStorageItem[]
}

export interface DatabaseRoleInfo {
  name: string
  isSuperuser: boolean
  canLogin: boolean
  canCreateDb: boolean
  canCreateRole: boolean
  connectionLimit?: number
  validUntil?: string | null
  memberOf: string[]
  isSystem?: boolean
}

export interface DatabaseAutoEventInfo {
  name: string
  kind: 'trigger' | 'scheduled_event' | 'cron_job' | 'event_trigger'
  schema?: string
  target?: string
  timingOrSchedule: string
  event: string
  enabled: boolean
  definition?: string | null
}

export interface DatabaseAdminInfo {
  storage: DatabaseStorageInfo
  roles: DatabaseRoleInfo[]
  events: DatabaseAutoEventInfo[]
  schedulerNote?: string
}

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'dev-mode'
  | 'error'

export interface AppUpdateStatus {
  state: AppUpdateState
  currentVersion: string
  availableVersion?: string
  progressPercent?: number
  releaseNotes?: string
  message?: string
}

export interface DbApi {
  listConnections(): Promise<ConnectionConfig[]>
  saveConnection(
    conn: Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string }
  ): Promise<ConnectionConfig>
  deleteConnection(id: string): Promise<void>
  testConnection(conn: Partial<ConnectionConfig>): Promise<ConnectionTestResult>
  connect(connectionId: string): Promise<ConnectionTestResult>
  disconnect(connectionId: string): Promise<void>
  getSchemas(connectionId: string): Promise<SchemaItem[]>
  getSchemaDetails(connectionId: string, schema: string): Promise<SchemaDetails>
  getDatabaseAdminInfo(connectionId: string): Promise<DatabaseAdminInfo>
  getColumns(connectionId: string, schema: string, table: string): Promise<ColumnMeta[]>
  getTableData(req: TableDataRequest): Promise<QueryResult>
  executeQuery(connectionId: string, sql: string): Promise<QueryResult>
  previewMutationsSql(req: CommitMutationsRequest): Promise<string[]>
  commitMutations(req: CommitMutationsRequest): Promise<CommitMutationsResult>
  pickSqliteFile(mode: 'open' | 'create'): Promise<string | null>
  getUpdateStatus(): Promise<AppUpdateStatus>
  checkForUpdates(): Promise<AppUpdateStatus>
  downloadUpdate(): Promise<AppUpdateStatus>
  quitAndInstallUpdate(): Promise<void>
  onUpdateStatus(callback: (status: AppUpdateStatus) => void): () => void
}
