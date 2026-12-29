import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Database, Palette, Plus, RefreshCw, Terminal } from 'lucide-react'
import type {
  AppUpdateStatus,
  ColumnMeta,
  CommitMutationsResult,
  ConnectionConfig,
  ConnectionTestResult,
  DatabaseAdminInfo,
  QueryResult,
  SchemaDetails,
  SchemaItem,
  TableMutation
} from '@shared/types'
import { Sidebar } from './components/Sidebar/Sidebar'
import { ConnectionModal } from './components/ConnectionModal/ConnectionModal'
import { TopTabBar, type WorkspaceTab } from './components/Layout/TopTabBar'
import { StatusBar } from './components/Layout/StatusBar'
import { UpdateModal } from './components/Layout/UpdateModal'
import { DataGrid } from './components/DataGrid/DataGrid'
import { SqlEditorPane } from './components/SqlEditor/SqlEditorPane'
import { StructureView } from './components/StructureView/StructureView'
import { SchemaOverviewPane } from './components/SchemaView/SchemaOverviewPane'
import {
  DatabaseAdminPane,
  type AdminSection
} from './components/AdminView/DatabaseAdminPane'
import { quoteIfNeeded } from './utils/sqlCompletion'
import { getNextSqlTabNumber } from './utils/tabUtils'
import { useTheme } from './hooks/useTheme'

interface TableTabState {
  data: QueryResult | null
  loading: boolean
  error: string | null
  limit: number
  offset: number
  sortColumn?: string
  sortDir?: 'ASC' | 'DESC'
  whereClause: string
}

interface QueryTabState {
  sql: string
  result: QueryResult | null
  executing: boolean
  error: string | null
}

interface StructureTabState {
  columns: ColumnMeta[]
  loading: boolean
  error: string | null
}

interface ConnectionMeta {
  serverVersion?: string
  latencyMs?: number
}

const DEFAULT_PAGE_LIMIT = 50
const DEFAULT_SQL = `-- Consulta rápida en KalyxDB
-- Ctrl+Enter para ejecutar la selección o el documento completo
SELECT * FROM brand_palettes;`

function createTabId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export default function App() {
  const [connections, setConnections] = useState<ConnectionConfig[]>([])
  const [activeConnectionId, setActiveConnectionId] = useState<string | null>(null)
  const [connectedIds, setConnectedIds] = useState<Set<string>>(() => new Set())
  const [connectingId, setConnectingId] = useState<string | null>(null)
  const [connectionMeta, setConnectionMeta] = useState<Record<string, ConnectionMeta>>({})

  const [schemasByConn, setSchemasByConn] = useState<Record<string, SchemaItem[]>>({})
  const [loadingSchemas, setLoadingSchemas] = useState(false)

  const [tabs, setTabs] = useState<WorkspaceTab[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)

  const [tableStates, setTableStates] = useState<Record<string, TableTabState>>({})
  const [queryStates, setQueryStates] = useState<Record<string, QueryTabState>>({})
  const [structureStates, setStructureStates] = useState<Record<string, StructureTabState>>({})
  const [schemaDetailsByKey, setSchemaDetailsByKey] = useState<Record<string, SchemaDetails>>({})
  const [schemaLoadingKeys, setSchemaLoadingKeys] = useState<Set<string>>(() => new Set())
  const [schemaErrorByKey, setSchemaErrorByKey] = useState<Record<string, string | null>>({})
  const [adminInfoByConn, setAdminInfoByConn] = useState<Record<string, DatabaseAdminInfo>>({})
  const [adminLoadingConns, setAdminLoadingConns] = useState<Set<string>>(() => new Set())
  const [adminErrorByConn, setAdminErrorByConn] = useState<Record<string, string | null>>({})

  const [modalOpen, setModalOpen] = useState(false)
  const [editingConnection, setEditingConnection] = useState<ConnectionConfig | null>(null)
  const [updateModalOpen, setUpdateModalOpen] = useState(false)
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null)

  const { theme, isLight, setTheme } = useTheme()

  const [lastActionMessage, setLastActionMessage] = useState<string>('Listo')
  const [lastActionError, setLastActionError] = useState<string | null>(null)

  useEffect(() => {
    void window.dbApi
      .getUpdateStatus()
      .then(setUpdateStatus)
      .catch(() => {})
    const unsubscribe = window.dbApi.onUpdateStatus((status) => {
      setUpdateStatus(status)
    })
    return unsubscribe
  }, [])

  const didInitRef = useRef(false)
  const tableStatesRef = useRef<Record<string, TableTabState>>({})
  tableStatesRef.current = tableStates
  const tabsRef = useRef<WorkspaceTab[]>([])
  tabsRef.current = tabs

  const activeConnection = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) ?? null,
    [connections, activeConnectionId]
  )

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  )

  const activeSchemas = useMemo(
    () => (activeConnectionId ? schemasByConn[activeConnectionId] ?? [] : []),
    [activeConnectionId, schemasByConn]
  )

  const notify = useCallback((msg: string, err: string | null = null) => {
    setLastActionMessage(msg)
    setLastActionError(err)
  }, [])

  const loadSchemas = useCallback(
    async (connectionId: string): Promise<SchemaItem[]> => {
      setLoadingSchemas(true)
      try {
        const list = await window.dbApi.getSchemas(connectionId)
        setSchemasByConn((prev) => ({ ...prev, [connectionId]: list }))
        return list
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        notify('Error cargando esquemas', msg)
        return []
      } finally {
        setLoadingSchemas(false)
      }
    },
    [notify]
  )

  const fetchTableData = useCallback(
    async (
      tabId: string,
      connectionId: string,
      schema: string,
      table: string,
      opts: Partial<TableTabState> = {}
    ) => {
      const existing = tableStatesRef.current[tabId]
      const limit = opts.limit ?? existing?.limit ?? DEFAULT_PAGE_LIMIT
      const offset = opts.offset ?? existing?.offset ?? 0
      const sortColumn = 'sortColumn' in opts ? opts.sortColumn : existing?.sortColumn
      const sortDir = 'sortDir' in opts ? opts.sortDir : existing?.sortDir
      const whereClause = opts.whereClause ?? existing?.whereClause ?? ''

      setTableStates((prev) => ({
        ...prev,
        [tabId]: {
          data: prev[tabId]?.data ?? null,
          loading: true,
          error: null,
          limit,
          offset,
          sortColumn,
          sortDir,
          whereClause
        }
      }))

      try {
        const res = await window.dbApi.getTableData({
          connectionId,
          schema,
          table,
          limit,
          offset,
          sortColumn,
          sortDir,
          whereClause: whereClause.trim() || undefined
        })
        setTableStates((prev) => ({
          ...prev,
          [tabId]: {
            ...(prev[tabId] ?? {
              limit,
              offset,
              sortColumn,
              sortDir,
              whereClause
            }),
            data: res,
            loading: false,
            error: res.error ?? null
          }
        }))
        if (res.error) {
          notify(`Error en ${table}`, res.error)
        } else {
          notify(`${table}: ${res.rows.length} filas (${res.durationMs} ms)`)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setTableStates((prev) => ({
          ...prev,
          [tabId]: {
            ...(prev[tabId] ?? {
              data: null,
              limit,
              offset,
              whereClause
            }),
            loading: false,
            error: msg
          }
        }))
        notify(`Error leyendo ${table}`, msg)
      }
    },
    [notify]
  )

  const openTableData = useCallback(
    (schema: string, table: string, connIdOverride?: string) => {
      const connId = connIdOverride ?? activeConnectionId
      if (!connId) return

      const existing = tabs.find(
        (t) =>
          t.type === 'table' &&
          t.connectionId === connId &&
          t.schema === schema &&
          t.table === table
      )
      if (existing) {
        setActiveTabId(existing.id)
        return
      }

      const tabId = createTabId('tbl')
      const newTab: WorkspaceTab = {
        id: tabId,
        type: 'table',
        title: table,
        connectionId: connId,
        schema,
        table,
        dirty: false
      }
      setTabs((prev) => [...prev, newTab])
      setActiveTabId(tabId)
      void fetchTableData(tabId, connId, schema, table, {
        limit: DEFAULT_PAGE_LIMIT,
        offset: 0,
        whereClause: ''
      })
    },
    [activeConnectionId, fetchTableData, tabs]
  )

  const loadStructure = useCallback(
    async (tabId: string, connectionId: string, schema: string, table: string) => {
      setStructureStates((prev) => ({
        ...prev,
        [tabId]: { columns: prev[tabId]?.columns ?? [], loading: true, error: null }
      }))
      try {
        const cols = await window.dbApi.getColumns(connectionId, schema, table)
        setStructureStates((prev) => ({
          ...prev,
          [tabId]: { columns: cols, loading: false, error: null }
        }))
        notify(`Estructura de ${table}: ${cols.length} columnas`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setStructureStates((prev) => ({
          ...prev,
          [tabId]: { columns: [], loading: false, error: msg }
        }))
        notify(`Error cargando estructura`, msg)
      }
    },
    [notify]
  )

  const loadSchemaDetails = useCallback(
    async (connectionId: string, schema: string, silent = false) => {
      const key = `${connectionId}\0${schema}`
      setSchemaLoadingKeys((prev) => {
        const next = new Set(prev)
        next.add(key)
        return next
      })
      setSchemaErrorByKey((prev) => ({ ...prev, [key]: null }))
      try {
        const details = await window.dbApi.getSchemaDetails(connectionId, schema)
        setSchemaDetailsByKey((prev) => ({ ...prev, [key]: details }))
        if (!silent) {
          notify(
            `Esquema ${schema}: ${details.tables.length} objetos, ${details.constraints.length} restricciones`
          )
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setSchemaErrorByKey((prev) => ({ ...prev, [key]: msg }))
        if (!silent) notify(`Error cargando esquema ${schema}`, msg)
      } finally {
        setSchemaLoadingKeys((prev) => {
          const next = new Set(prev)
          next.delete(key)
          return next
        })
      }
    },
    [notify]
  )

  const loadDatabaseAdminInfo = useCallback(
    async (connectionId: string, silent = false) => {
      setAdminLoadingConns((prev) => {
        const next = new Set(prev)
        next.add(connectionId)
        return next
      })
      setAdminErrorByConn((prev) => ({ ...prev, [connectionId]: null }))
      try {
        const info = await window.dbApi.getDatabaseAdminInfo(connectionId)
        setAdminInfoByConn((prev) => ({ ...prev, [connectionId]: info }))
        if (!silent) {
          notify(
            `Admin BD: ${info.roles.length} roles, ${info.events.length} eventos`
          )
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setAdminErrorByConn((prev) => ({ ...prev, [connectionId]: msg }))
        if (!silent) notify('Error cargando administración BD', msg)
      } finally {
        setAdminLoadingConns((prev) => {
          const next = new Set(prev)
          next.delete(connectionId)
          return next
        })
      }
    },
    [notify]
  )

  const openSchemaOverview = useCallback(
    (schema: string, subTab: 'er' | 'views' | 'constraints' = 'er') => {
      if (!activeConnectionId) return
      const existing = tabsRef.current.find(
        (t) =>
          t.type === 'schema' &&
          t.connectionId === activeConnectionId &&
          t.schema === schema
      )
      if (existing) {
        setTabs((prev) =>
          prev.map((t) => (t.id === existing.id ? { ...t, schemaSubTab: subTab } : t))
        )
        setActiveTabId(existing.id)
        return
      }
      const tabId = createTabId('sch')
      setTabs((prev) => [
        ...prev,
        {
          id: tabId,
          type: 'schema',
          title: `${schema} · esquema`,
          connectionId: activeConnectionId,
          schema,
          schemaSubTab: subTab
        }
      ])
      setActiveTabId(tabId)
      void loadSchemaDetails(activeConnectionId, schema)
    },
    [activeConnectionId, loadSchemaDetails]
  )

  const openAdminSection = useCallback(
    (section: AdminSection) => {
      if (!activeConnectionId) return
      const existing = tabsRef.current.find(
        (t) => t.type === 'admin' && t.connectionId === activeConnectionId
      )
      if (existing) {
        setTabs((prev) =>
          prev.map((t) => (t.id === existing.id ? { ...t, adminSection: section } : t))
        )
        setActiveTabId(existing.id)
        return
      }
      const tabId = createTabId('adm')
      const conn = connections.find((c) => c.id === activeConnectionId)
      setTabs((prev) => [
        ...prev,
        {
          id: tabId,
          type: 'admin',
          title: `Admin · ${conn?.name ?? 'BD'}`,
          connectionId: activeConnectionId,
          adminSection: section
        }
      ])
      setActiveTabId(tabId)
      void loadDatabaseAdminInfo(activeConnectionId)
    },
    [activeConnectionId, connections, loadDatabaseAdminInfo]
  )

  const openTableStructure = useCallback(
    (schema: string, table: string) => {
      if (!activeConnectionId) return
      const existing = tabs.find(
        (t) =>
          t.type === 'structure' &&
          t.connectionId === activeConnectionId &&
          t.schema === schema &&
          t.table === table
      )
      if (existing) {
        setActiveTabId(existing.id)
        return
      }
      const tabId = createTabId('str')
      const newTab: WorkspaceTab = {
        id: tabId,
        type: 'structure',
        title: `${table} · estructura`,
        connectionId: activeConnectionId,
        schema,
        table
      }
      setTabs((prev) => [...prev, newTab])
      setActiveTabId(tabId)
      void loadStructure(tabId, activeConnectionId, schema, table)
      if (!schemaDetailsByKey[`${activeConnectionId}\0${schema}`]) {
        void loadSchemaDetails(activeConnectionId, schema, true)
      }
    },
    [activeConnectionId, loadSchemaDetails, loadStructure, schemaDetailsByKey, tabs]
  )

  const openNewQueryTab = useCallback(
    (initialSqlOverride?: string) => {
      const connId = activeConnectionId ?? connections[0]?.id
      if (!connId) return
      const num = getNextSqlTabNumber(tabsRef.current)
      const tabId = createTabId('sql')
      const conn = connections.find((c) => c.id === connId)
      const dialect = conn?.dialect ?? 'sqlite'
      const firstTable = schemasByConn[connId]?.[0]?.tables?.[0]
      const initialSql =
        initialSqlOverride ??
        (firstTable
          ? dialect === 'mongodb'
            ? `db.${firstTable.name}.find({})`
            : `-- Consulta en ${conn?.name ?? 'BD'}\nSELECT * FROM ${
                dialect === 'sqlite' || firstTable.schema === 'main'
                  ? quoteIfNeeded(firstTable.name, dialect)
                  : `${quoteIfNeeded(firstTable.schema, dialect)}.${quoteIfNeeded(firstTable.name, dialect)}`
              } LIMIT 50;`
          : DEFAULT_SQL)

      setTabs((prev) => [
        ...prev,
        {
          id: tabId,
          type: 'query',
          title: `SQL ${num}`,
          connectionId: connId
        }
      ])
      setQueryStates((prev) => ({
        ...prev,
        [tabId]: {
          sql: initialSql,
          result: null,
          executing: false,
          error: null
        }
      }))
      setActiveTabId(tabId)
    },
    [activeConnectionId, connections, schemasByConn]
  )

  const connectAndLoad = useCallback(
    async (connId: string, openDefaultTable = false) => {
      setConnectingId(connId)
      setActiveConnectionId(connId)
      try {
        const res: ConnectionTestResult = await window.dbApi.connect(connId)
        if (!res.ok) {
          notify('Conexión fallida', res.error ?? 'Error desconocido')
          return
        }
        setConnectedIds((prev) => {
          const next = new Set(prev)
          next.add(connId)
          return next
        })
        setConnectionMeta((prev) => ({
          ...prev,
          [connId]: { serverVersion: res.serverVersion, latencyMs: res.latencyMs }
        }))
        notify(`Conectado (${res.latencyMs} ms)`)
        const schemas = await loadSchemas(connId)
        void loadDatabaseAdminInfo(connId, true)
        const conn = connections.find((c) => c.id === connId)
        if (conn?.dialect !== 'mongodb') {
          const firstSchemaName = schemas[0]?.name
          if (firstSchemaName) {
            void loadSchemaDetails(connId, firstSchemaName, true)
          }
        }
        if (openDefaultTable) {
          const firstSchema = schemas[0]
          const preferred =
            firstSchema?.tables.find((t) => t.name === 'brand_palettes') ??
            firstSchema?.tables[0]
          if (preferred) {
            const tabId = createTabId('tbl')
            setTabs([
              {
                id: tabId,
                type: 'table',
                title: preferred.name,
                connectionId: connId,
                schema: preferred.schema,
                table: preferred.name,
                dirty: false
              }
            ])
            setActiveTabId(tabId)
            await fetchTableData(tabId, connId, preferred.schema, preferred.name)
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        notify('Error al conectar', msg)
      } finally {
        setConnectingId(null)
      }
    },
    [connections, fetchTableData, loadDatabaseAdminInfo, loadSchemaDetails, loadSchemas, notify]
  )

  useEffect(() => {
    if (didInitRef.current) return
    didInitRef.current = true

    const bootstrap = async () => {
      try {
        const list = await window.dbApi.listConnections()
        setConnections(list)
        const initial = list.find((c) => c.isDemo) ?? list[0]
        if (initial) {
          await connectAndLoad(initial.id, true)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        notify('Error inicializando conexiones', msg)
      }
    }

    void bootstrap()
  }, [connectAndLoad, notify])

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === tabId)
        const next = prev.filter((t) => t.id !== tabId)
        if (activeTabId === tabId) {
          const fallback = next[Math.max(0, idx - 1)] ?? next[0] ?? null
          setActiveTabId(fallback?.id ?? null)
        }
        return next
      })
      setTableStates((prev) => {
        const { [tabId]: _removed, ...rest } = prev
        return rest
      })
      setQueryStates((prev) => {
        const { [tabId]: _removed, ...rest } = prev
        return rest
      })
      setStructureStates((prev) => {
        const { [tabId]: _removed, ...rest } = prev
        return rest
      })
    },
    [activeTabId]
  )

  const handleSaveConnection = useCallback(
    async (conn: Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string }) => {
      const saved = await window.dbApi.saveConnection(conn)
      const list = await window.dbApi.listConnections()
      setConnections(list)
      setModalOpen(false)
      setEditingConnection(null)
      await connectAndLoad(saved.id, false)
    },
    [connectAndLoad]
  )

  const handleDeleteConnection = useCallback(
    async (id: string) => {
      await window.dbApi.deleteConnection(id)
      const list = await window.dbApi.listConnections()
      setConnections(list)
      setConnectedIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      setTabs((prev) => prev.filter((t) => t.connectionId !== id))
      setSchemasByConn((prev) => {
        const { [id]: _removed, ...rest } = prev
        return rest
      })
      if (activeConnectionId === id) {
        const fallback = list[0] ?? null
        setActiveConnectionId(fallback?.id ?? null)
        if (fallback) {
          void connectAndLoad(fallback.id, false)
        }
      }
      notify('Conexión eliminada')
    },
    [activeConnectionId, connectAndLoad, notify]
  )

  const handleExecuteQuery = useCallback(
    async (tabId: string, connectionId: string, sqlToRun: string) => {
      setQueryStates((prev) => ({
        ...prev,
        [tabId]: {
          ...(prev[tabId] ?? { sql: sqlToRun, result: null }),
          executing: true,
          error: null
        }
      }))
      try {
        const res = await window.dbApi.executeQuery(connectionId, sqlToRun)
        setQueryStates((prev) => ({
          ...prev,
          [tabId]: {
            ...(prev[tabId] ?? { sql: sqlToRun }),
            result: res,
            executing: false,
            error: res.error ?? null
          }
        }))
        if (res.error) {
          notify('Error en consulta SQL', res.error)
        } else {
          notify(
            res.rows.length > 0
              ? `Consulta OK: ${res.rows.length} filas (${res.durationMs} ms)`
              : `Consulta OK: ${res.affectedRows ?? 0} afectadas (${res.durationMs} ms)`
          )
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setQueryStates((prev) => ({
          ...prev,
          [tabId]: {
            ...(prev[tabId] ?? { sql: sqlToRun, result: null }),
            executing: false,
            error: msg
          }
        }))
        notify('Error ejecutando SQL', msg)
      }
    },
    [notify]
  )

  const handleCommitMutations = useCallback(
    async (
      tabId: string,
      connId: string,
      schema: string,
      table: string,
      mutations: TableMutation[]
    ): Promise<CommitMutationsResult> => {
      const res = await window.dbApi.commitMutations({
        connectionId: connId,
        schema,
        table,
        mutations
      })
      if (res.ok) {
        notify(`${res.appliedCount} cambios guardados (${res.durationMs} ms)`)
        await fetchTableData(tabId, connId, schema, table)
      } else {
        notify('Error guardando cambios', res.error ?? 'Error SQL')
      }
      return res
    },
    [fetchTableData, notify]
  )

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        openNewQueryTab()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openNewQueryTab])

  const activeTableRef =
    activeTab && (activeTab.type === 'table' || activeTab.type === 'structure') && activeTab.schema && activeTab.table
      ? { schema: activeTab.schema, table: activeTab.table }
      : null

  const activeRowCount = useMemo(() => {
    if (!activeTab) return undefined
    if (activeTab.type === 'table') {
      return tableStates[activeTab.id]?.data?.totalRows ?? tableStates[activeTab.id]?.data?.rows.length
    }
    if (activeTab.type === 'query') {
      return queryStates[activeTab.id]?.result?.rows.length
    }
    return undefined
  }, [activeTab, queryStates, tableStates])

  const tabConnection = useMemo(
    () =>
      activeTab
        ? connections.find((c) => c.id === activeTab.connectionId) ?? activeConnection
        : activeConnection,
    [activeConnection, activeTab, connections]
  )

  const activeSchemaDetailsBySchema = useMemo(() => {
    const out: Record<string, SchemaDetails> = {}
    if (!activeConnectionId) return out
    const prefix = `${activeConnectionId}\0`
    for (const [key, val] of Object.entries(schemaDetailsByKey)) {
      if (key.startsWith(prefix)) {
        out[key.slice(prefix.length)] = val
      }
    }
    return out
  }, [activeConnectionId, schemaDetailsByKey])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          connections={connections}
          activeConnectionId={activeConnectionId}
          activeDialect={activeConnection?.dialect}
          connectedIds={connectedIds}
          connectingId={connectingId}
          schemas={activeSchemas}
          schemaDetailsBySchema={activeSchemaDetailsBySchema}
          loadingSchemas={loadingSchemas}
          activeTable={activeTableRef}
          activeSchema={activeTab?.type === 'schema' ? activeTab.schema ?? null : null}
          activeSchemaSubTab={activeTab?.type === 'schema' ? activeTab.schemaSubTab ?? 'er' : null}
          onSelectConnection={(id) => {
            if (connectedIds.has(id)) {
              setActiveConnectionId(id)
              if (!schemasByConn[id]) void loadSchemas(id)
              if (!adminInfoByConn[id]) void loadDatabaseAdminInfo(id, true)
            } else {
              void connectAndLoad(id, false)
            }
          }}
          onNewConnection={() => {
            setEditingConnection(null)
            setModalOpen(true)
          }}
          onEditConnection={(conn) => {
            setEditingConnection(conn)
            setModalOpen(true)
          }}
          onDeleteConnection={(id) => void handleDeleteConnection(id)}
          onOpenTableData={(schema, table) => openTableData(schema, table)}
          onOpenTableStructure={openTableStructure}
          onOpenSchemaOverview={openSchemaOverview}
          onLoadSchemaDetails={(schema) => {
            if (activeConnectionId) void loadSchemaDetails(activeConnectionId, schema, true)
          }}
          onOpenAdminSection={openAdminSection}
          onNewQueryTab={() => openNewQueryTab()}
          onRefreshSchemas={() => {
            if (activeConnectionId) {
              void loadSchemas(activeConnectionId)
              for (const s of activeSchemas) {
                void loadSchemaDetails(activeConnectionId, s.name, true)
              }
            }
          }}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopTabBar
            tabs={tabs}
            activeTabId={activeTabId}
            theme={theme}
            onThemeChange={setTheme}
            onSelectTab={setActiveTabId}
            onCloseTab={handleCloseTab}
            onNewQueryTab={() => openNewQueryTab()}
          />

          <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-950">
            {!activeTab && (
              <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 shadow-lg shadow-indigo-500/10">
                  <Database className="h-8 w-8 text-indigo-400" />
                </div>
                <div className="max-w-md space-y-2">
                  <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                    KalyxDB
                  </h1>
                  <p className="text-sm text-zinc-400">
                    Cliente SQL moderno para PostgreSQL, MySQL y SQLite con edición en directo, preview inteligente de colores y auto-refresh configurable.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => openNewQueryTab()}
                    disabled={!activeConnectionId}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-40"
                  >
                    <Terminal className="h-4 w-4" />
                    Nueva consulta SQL
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingConnection(null)
                      setModalOpen(true)
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
                  >
                    <Plus className="h-4 w-4" />
                    Nueva conexión
                  </button>
                </div>
                <div className="mt-4 grid max-w-xl grid-cols-3 gap-3 text-left">
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
                    <Palette className="mb-1.5 h-4 w-4 text-pink-400" />
                    <div className="text-xs font-medium text-zinc-200">Color Preview</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">HEX, RGB, HSL y picker inline</div>
                  </div>
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
                    <Database className="mb-1.5 h-4 w-4 text-indigo-400" />
                    <div className="text-xs font-medium text-zinc-200">Edición en vivo</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">Transacciones y preview SQL</div>
                  </div>
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
                    <RefreshCw className="mb-1.5 h-4 w-4 text-emerald-400" />
                    <div className="text-xs font-medium text-zinc-200">Auto-Refresh</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">Off por defecto, pausa al editar</div>
                  </div>
                </div>
              </div>
            )}

            {activeTab && activeTab.type === 'table' && activeTab.schema && activeTab.table && (
              (() => {
                const st = tableStates[activeTab.id] ?? {
                  data: null,
                  loading: false,
                  error: null,
                  limit: DEFAULT_PAGE_LIMIT,
                  offset: 0,
                  whereClause: ''
                }
                const schema = activeTab.schema!
                const table = activeTab.table!
                const connId = activeTab.connectionId
                return (
                  <DataGrid
                    key={activeTab.id}
                    data={st.data}
                    loading={st.loading}
                    error={st.error}
                    title={`${schema === 'main' ? '' : `${schema}.`}${table}`}
                    editable={Boolean(st.data?.editable)}
                    dialect={tabConnection?.dialect ?? 'sqlite'}
                    schema={schema}
                    table={table}
                    sortColumn={st.sortColumn}
                    sortDir={st.sortDir}
                    whereClause={st.whereClause}
                    limit={st.limit}
                    offset={st.offset}
                    showAutoRefresh={true}
                    autoRefreshDefaultEnabled={false}
                    onSort={(col, dir) =>
                      void fetchTableData(activeTab.id, connId, schema, table, {
                        sortColumn: col,
                        sortDir: dir,
                        offset: 0
                      })
                    }
                    onWhereChange={(whereClause) =>
                      void fetchTableData(activeTab.id, connId, schema, table, {
                        whereClause,
                        offset: 0
                      })
                    }
                    onPageChange={(offset, limit) =>
                      void fetchTableData(activeTab.id, connId, schema, table, {
                        offset,
                        limit
                      })
                    }
                    onRefresh={() => fetchTableData(activeTab.id, connId, schema, table)}
                    onPreviewMutations={(mutations) =>
                      window.dbApi.previewMutationsSql({
                        connectionId: connId,
                        schema,
                        table,
                        mutations
                      })
                    }
                    onCommitMutations={(mutations) =>
                      handleCommitMutations(activeTab.id, connId, schema, table, mutations)
                    }
                    onDirtyChange={(dirty) =>
                      setTabs((prev) =>
                        prev.map((t) => (t.id === activeTab.id ? { ...t, dirty } : t))
                      )
                    }
                    onOpenStructure={() => openTableStructure(schema, table)}
                  />
                )
              })()
            )}

            {activeTab && activeTab.type === 'query' && (
              (() => {
                const st = queryStates[activeTab.id] ?? {
                  sql: DEFAULT_SQL,
                  result: null,
                  executing: false,
                  error: null
                }
                const connId = activeTab.connectionId
                const connSchemas = schemasByConn[connId] ?? []
                return (
                  <SqlEditorPane
                    key={activeTab.id}
                    sql={st.sql}
                    dialect={tabConnection?.dialect ?? 'sqlite'}
                    schemas={connSchemas}
                    result={st.result}
                    executing={st.executing}
                    error={st.error}
                    isLightTheme={isLight}
                    onChange={(sql) =>
                      setQueryStates((prev) => ({
                        ...prev,
                        [activeTab.id]: {
                          ...(prev[activeTab.id] ?? { result: null, executing: false, error: null }),
                          sql
                        }
                      }))
                    }
                    onExecute={(sqlToRun) =>
                      void handleExecuteQuery(activeTab.id, connId, sqlToRun)
                    }
                    renderResults={(result) => (
                      <DataGrid
                        data={result}
                        loading={st.executing}
                        error={st.error}
                        editable={false}
                        dialect={tabConnection?.dialect ?? 'sqlite'}
                        compact={true}
                        showAutoRefresh={true}
                        autoRefreshDefaultEnabled={false}
                        onRefresh={() => handleExecuteQuery(activeTab.id, connId, st.sql)}
                      />
                    )}
                  />
                )
              })()
            )}

            {activeTab && activeTab.type === 'structure' && activeTab.schema && activeTab.table && (
              (() => {
                const st = structureStates[activeTab.id] ?? {
                  columns: [],
                  loading: false,
                  error: null
                }
                const schema = activeTab.schema!
                const table = activeTab.table!
                const sDetails = schemaDetailsByKey[`${activeTab.connectionId}\0${schema}`]
                const tableConstraints =
                  sDetails?.constraints.filter((c) => c.table === table) ?? []
                const viewDef =
                  sDetails?.views.find((v) => v.name === table)?.definition ?? null
                return (
                  <StructureView
                    schema={schema}
                    table={table}
                    columns={st.columns}
                    constraints={tableConstraints}
                    viewDefinition={viewDef}
                    loading={st.loading}
                    error={st.error}
                    onRefresh={() => {
                      void loadStructure(activeTab.id, activeTab.connectionId, schema, table)
                      void loadSchemaDetails(activeTab.connectionId, schema, true)
                    }}
                    onOpenData={() => openTableData(schema, table, activeTab.connectionId)}
                  />
                )
              })()
            )}

            {activeTab && activeTab.type === 'schema' && activeTab.schema && (
              (() => {
                const schema = activeTab.schema!
                const connId = activeTab.connectionId
                const key = `${connId}\0${schema}`
                return (
                  <SchemaOverviewPane
                    key={activeTab.id}
                    schema={schema}
                    details={schemaDetailsByKey[key] ?? null}
                    loading={schemaLoadingKeys.has(key)}
                    error={schemaErrorByKey[key] ?? null}
                    initialSubTab={activeTab.schemaSubTab ?? 'er'}
                    onRefresh={() => void loadSchemaDetails(connId, schema)}
                    onOpenTableData={(s, t) => openTableData(s, t, connId)}
                    onOpenTableStructure={(s, t) => openTableStructure(s, t)}
                    onRunSqlInNewTab={(sql) => openNewQueryTab(sql)}
                  />
                )
              })()
            )}

            {activeTab && activeTab.type === 'admin' && (
              (() => {
                const connId = activeTab.connectionId
                const conn = connections.find((c) => c.id === connId) ?? activeConnection
                return (
                  <DatabaseAdminPane
                    key={activeTab.id}
                    connectionName={conn?.name ?? 'BD'}
                    dialect={conn?.dialect ?? 'sqlite'}
                    info={adminInfoByConn[connId] ?? null}
                    loading={adminLoadingConns.has(connId)}
                    error={adminErrorByConn[connId] ?? null}
                    initialSection={activeTab.adminSection ?? 'storage'}
                    onRefresh={() => void loadDatabaseAdminInfo(connId)}
                    onOpenTableData={(s, t) => openTableData(s, t, connId)}
                  />
                )
              })()
            )}
          </main>
        </div>
      </div>

      <StatusBar
        connection={tabConnection}
        connected={Boolean(tabConnection && connectedIds.has(tabConnection.id))}
        serverVersion={tabConnection ? connectionMeta[tabConnection.id]?.serverVersion : undefined}
        latencyMs={tabConnection ? connectionMeta[tabConnection.id]?.latencyMs : undefined}
        rowCount={activeRowCount}
        usedBytes={tabConnection ? adminInfoByConn[tabConnection.id]?.storage.usedBytes : undefined}
        freeBytes={tabConnection ? adminInfoByConn[tabConnection.id]?.storage.freeBytes : undefined}
        updateStatus={updateStatus}
        onOpenAdmin={() => openAdminSection('storage')}
        onOpenUpdates={() => setUpdateModalOpen(true)}
        lastActionMessage={lastActionMessage}
        lastActionError={lastActionError}
      />

      <UpdateModal
        isOpen={updateModalOpen}
        status={updateStatus}
        onClose={() => setUpdateModalOpen(false)}
        onCheck={() => void window.dbApi.checkForUpdates().then(setUpdateStatus)}
        onDownload={() => void window.dbApi.downloadUpdate().then(setUpdateStatus)}
        onInstall={() => void window.dbApi.quitAndInstallUpdate()}
      />

      <ConnectionModal
        isOpen={modalOpen}
        initial={editingConnection}
        onClose={() => {
          setModalOpen(false)
          setEditingConnection(null)
        }}
        onTest={(conn) => window.dbApi.testConnection(conn)}
        onSave={handleSaveConnection}
        onPickSqliteFile={(mode) => window.dbApi.pickSqliteFile(mode)}
      />
    </div>
  )
}
