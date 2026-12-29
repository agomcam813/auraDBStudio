import React, { useMemo, useState } from 'react'
import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  Eye,
  GitFork,
  HardDrive,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Users,
  X
} from 'lucide-react'
import type { ConnectionConfig, ConstraintType, DbDialect, SchemaDetails, SchemaItem } from '@shared/types'
import type { AdminSection } from '../AdminView/DatabaseAdminPane'

export interface SidebarProps {
  connections: ConnectionConfig[]
  activeConnectionId: string | null
  activeDialect?: DbDialect
  connectedIds: Set<string>
  connectingId?: string | null
  schemas: SchemaItem[]
  schemaDetailsBySchema?: Record<string, SchemaDetails>
  loadingSchemas?: boolean
  activeTable?: { schema: string; table: string } | null
  activeSchema?: string | null
  activeSchemaSubTab?: 'er' | 'views' | 'constraints' | null
  onSelectConnection: (id: string) => void
  onNewConnection: () => void
  onEditConnection: (conn: ConnectionConfig) => void
  onDeleteConnection: (id: string) => void
  onOpenTableData: (schema: string, table: string) => void
  onOpenTableStructure: (schema: string, table: string) => void
  onOpenSchemaOverview: (schema: string, subTab?: 'er' | 'views' | 'constraints') => void
  onLoadSchemaDetails?: (schema: string) => void
  onOpenAdminSection: (section: AdminSection) => void
  onNewQueryTab: () => void
  onRefreshSchemas: () => void
}

const DIALECT_BADGE: Record<DbDialect, { code: string; className: string; name: string }> = {
  postgres: {
    code: 'PG',
    name: 'PostgreSQL',
    className: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/25'
  },
  mysql: {
    code: 'MY',
    name: 'MySQL',
    className: 'bg-amber-500/15 text-amber-300 border-amber-400/25'
  },
  sqlite: {
    code: 'SQ',
    name: 'SQLite',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
  },
  mongodb: {
    code: 'MG',
    name: 'MongoDB / NoSQL',
    className: 'bg-lime-500/15 text-lime-300 border-lime-400/25'
  }
}

function formatRowCount(count?: number): string | null {
  if (typeof count !== 'number' || Number.isNaN(count)) return null
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`
  return String(count)
}

const CONSTRAINT_SHORT_BADGE: Record<ConstraintType, { code: string; className: string }> = {
  'PRIMARY KEY': {
    code: 'PK',
    className: 'bg-amber-500/15 text-amber-300 border-amber-400/25'
  },
  'FOREIGN KEY': {
    code: 'FK',
    className: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/25'
  },
  UNIQUE: {
    code: 'UQ',
    className: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/25'
  },
  CHECK: {
    code: 'CK',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  connections,
  activeConnectionId,
  activeDialect,
  connectedIds,
  connectingId = null,
  schemas,
  schemaDetailsBySchema = {},
  loadingSchemas = false,
  activeTable = null,
  activeSchema = null,
  activeSchemaSubTab = null,
  onSelectConnection,
  onNewConnection,
  onEditConnection,
  onDeleteConnection,
  onOpenTableData,
  onOpenTableStructure,
  onOpenSchemaOverview,
  onLoadSchemaDetails,
  onOpenAdminSection,
  onNewQueryTab,
  onRefreshSchemas
}) => {
  const [search, setSearch] = useState('')
  const [collapsedSchemas, setCollapsedSchemas] = useState<Set<string>>(() => new Set())
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set())
  const [expandedConstraintFolders, setExpandedConstraintFolders] = useState<Set<string>>(
    () => new Set()
  )
  const isNoSql = activeDialect === 'mongodb'

  const toggleSchema = (schemaName: string): void => {
    setCollapsedSchemas((prev) => {
      const next = new Set(prev)
      if (next.has(schemaName)) {
        next.delete(schemaName)
        onLoadSchemaDetails?.(schemaName)
      } else {
        next.add(schemaName)
      }
      return next
    })
  }

  const toggleFolder = (key: string): void => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleConstraintsFolder = (schemaName: string): void => {
    setExpandedConstraintFolders((prev) => {
      const next = new Set(prev)
      if (next.has(schemaName)) {
        next.delete(schemaName)
      } else {
        next.add(schemaName)
        if (!schemaDetailsBySchema[schemaName]) {
          onLoadSchemaDetails?.(schemaName)
        }
      }
      return next
    })
  }

  const filteredSchemas = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return schemas
    return schemas
      .map((schema) => {
        const schemaMatch = schema.name.toLowerCase().includes(q)
        const matchingTables = schemaMatch
          ? schema.tables
          : schema.tables.filter((t) => t.name.toLowerCase().includes(q))
        return { ...schema, tables: matchingTables }
      })
      .filter((schema) => schema.tables.length > 0 || schema.name.toLowerCase().includes(q))
  }, [schemas, search])

  const totalTables = useMemo(
    () => schemas.reduce((sum, s) => sum + s.tables.length, 0),
    [schemas]
  )

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-white/[0.07] bg-obsidian-900 select-none">
      {/* Brand header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-500 shadow-[0_0_16px_-4px_rgba(99,102,241,0.75)]">
            <Database className="h-3.5 w-3.5 text-white" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[13px] font-semibold tracking-tight text-zinc-100">
              KalyxDB
            </div>
            <div className="text-[10px] font-medium tracking-wide text-zinc-500">
              SQL &amp; NoSQL Studio
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onNewConnection}
          title="Nueva conexión"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition-colors hover:border-indigo-400/40 hover:bg-indigo-500/20 hover:text-indigo-200"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Quick SQL button & Admin shortcuts */}
      <div className="shrink-0 space-y-1.5 px-2.5 pt-2.5 pb-1.5">
        <button
          type="button"
          onClick={onNewQueryTab}
          disabled={!activeConnectionId}
          className="flex h-8 w-full items-center justify-between rounded-lg border border-indigo-400/25 bg-indigo-500/12 px-2.5 text-xs font-medium text-indigo-200 transition-all hover:border-indigo-400/40 hover:bg-indigo-500/22 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span className="flex items-center gap-2">
            <Code2 className="h-3.5 w-3.5 text-indigo-300" />
            Nueva Consulta
          </span>
          <kbd className="rounded border border-indigo-300/20 bg-indigo-950/60 px-1 py-px font-mono text-[9.5px] text-indigo-300/80">
            Ctrl+N
          </kbd>
        </button>

        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            disabled={!activeConnectionId}
            onClick={() => onOpenAdminSection('storage')}
            title="Espacio y almacenamiento de la BD"
            className="flex h-7 items-center justify-center gap-1 rounded-md border border-white/[0.07] bg-white/[0.025] text-[10.5px] font-medium text-zinc-400 transition-colors hover:border-emerald-400/30 hover:bg-emerald-500/10 hover:text-emerald-200 disabled:opacity-40"
          >
            <HardDrive className="h-3 w-3 text-emerald-400/80" />
            Espacio
          </button>
          <button
            type="button"
            disabled={!activeConnectionId}
            onClick={() => onOpenAdminSection('roles')}
            title="Roles y usuarios de la BD"
            className="flex h-7 items-center justify-center gap-1 rounded-md border border-white/[0.07] bg-white/[0.025] text-[10.5px] font-medium text-zinc-400 transition-colors hover:border-indigo-400/30 hover:bg-indigo-500/10 hover:text-indigo-200 disabled:opacity-40"
          >
            <Users className="h-3 w-3 text-indigo-400/80" />
            Roles
          </button>
          <button
            type="button"
            disabled={!activeConnectionId}
            onClick={() => onOpenAdminSection('events')}
            title="Triggers y eventos automáticos"
            className="flex h-7 items-center justify-center gap-1 rounded-md border border-white/[0.07] bg-white/[0.025] text-[10.5px] font-medium text-zinc-400 transition-colors hover:border-amber-400/30 hover:bg-amber-500/10 hover:text-amber-200 disabled:opacity-40"
          >
            <CalendarClock className="h-3 w-3 text-amber-400/80" />
            Eventos
          </button>
        </div>
      </div>

      {/* Connections section */}
      <div className="shrink-0 border-b border-white/[0.06] px-2.5 pt-2 pb-2.5">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
            Conexiones ({connections.length})
          </span>
        </div>

        <div className="flex max-h-[196px] flex-col gap-1 overflow-y-auto pr-0.5">
          {connections.length === 0 ? (
            <button
              type="button"
              onClick={onNewConnection}
              className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/[0.1] bg-white/[0.02] py-4 text-center text-[11px] text-zinc-500 transition-colors hover:border-indigo-400/35 hover:text-zinc-300"
            >
              <Plus className="h-4 w-4" />
              <span>Añadir primera conexión</span>
            </button>
          ) : (
            connections.map((conn) => {
              const isActive = conn.id === activeConnectionId
              const isConnected = connectedIds.has(conn.id)
              const isConnecting = connectingId === conn.id
              const badge = DIALECT_BADGE[conn.dialect]

              return (
                <div
                  key={conn.id}
                  onClick={() => onSelectConnection(conn.id)}
                  className={`group relative flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 transition-all ${
                    isActive
                      ? 'border-white/[0.12] bg-obsidian-750/90 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                      : 'border-transparent bg-transparent text-zinc-400 hover:bg-white/[0.035] hover:text-zinc-200'
                  }`}
                >
                  {/* Color tag indicator */}
                  {conn.colorTag && (
                    <span
                      className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full"
                      style={{ backgroundColor: conn.colorTag }}
                    />
                  )}

                  {/* Dialect badge */}
                  <span
                    title={badge.name}
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[9.5px] font-bold tracking-tight ${badge.className}`}
                  >
                    {badge.code}
                  </span>

                  {/* Connection info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{conn.name}</span>
                      {conn.isDemo && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-violet-400/25 bg-violet-500/15 px-1 py-px font-mono text-[8.5px] font-semibold tracking-wider text-violet-300 uppercase">
                          <Sparkles className="h-2 w-2" />
                          DEMO
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-500">
                      {isConnecting ? (
                        <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin text-indigo-400" />
                      ) : (
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            isConnected
                              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]'
                              : 'bg-zinc-600'
                          }`}
                        />
                      )}
                      <span className="truncate">
                        {conn.dialect === 'sqlite' || (conn.dialect === 'mongodb' && conn.filePath)
                          ? conn.database || 'Archivo local'
                          : `${conn.host || 'localhost'}/${conn.database}`}
                      </span>
                    </div>
                  </div>

                  {/* Hover actions */}
                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      title="Editar conexión"
                      onClick={(e) => {
                        e.stopPropagation()
                        onEditConnection(conn)
                      }}
                      className="flex h-6 w-6 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Eliminar conexión"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteConnection(conn.id)
                      }}
                      className="flex h-6 w-6 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Schema Explorer */}
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Explorer header + search */}
        <div className="shrink-0 space-y-2 px-2.5 pt-2.5 pb-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
              Esquema {totalTables > 0 ? `(${totalTables})` : ''}
            </span>
            <button
              type="button"
              onClick={onRefreshSchemas}
              disabled={!activeConnectionId || loadingSchemas}
              title="Refrescar esquemas y tablas"
              className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${loadingSchemas ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tablas o vistas..."
              className="h-7.5 w-full rounded-md border border-white/[0.08] bg-obsidian-950/80 pr-7 pl-8 text-xs text-zinc-200 placeholder-zinc-600 transition-colors outline-none focus:border-indigo-400/50 focus:bg-obsidian-950"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                title="Limpiar búsqueda"
                className="absolute top-1/2 right-1.5 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Tree list */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {loadingSchemas && schemas.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              Cargando esquema...
            </div>
          ) : !activeConnectionId ? (
            <div className="px-3 py-8 text-center text-xs text-zinc-600">
              Selecciona una conexión para explorar sus tablas.
            </div>
          ) : filteredSchemas.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-zinc-600">
              {search ? 'Sin resultados para tu búsqueda.' : 'No se encontraron tablas.'}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {filteredSchemas.map((schema) => {
                const isSearching = search.trim().length > 0
                const isCollapsed = !isSearching && collapsedSchemas.has(schema.name)
                const isSchemaActive = activeSchema === schema.name
                const onlyTables = schema.tables.filter((t) => t.type === 'table')
                const onlyViews = schema.tables.filter((t) => t.type === 'view')

                const renderItem = (tbl: SchemaItem['tables'][number]) => {
                  const isSelected =
                    activeTable?.schema === schema.name && activeTable?.table === tbl.name
                  const rowBadge = formatRowCount(tbl.estimatedRows)

                  return (
                    <div
                      key={`${schema.name}.${tbl.name}`}
                      onClick={() => onOpenTableData(schema.name, tbl.name)}
                      className={`group flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs transition-colors ${
                        isSelected
                          ? 'bg-indigo-500/18 text-indigo-200'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      {tbl.type === 'view' ? (
                        <Eye className="h-3.5 w-3.5 shrink-0 text-cyan-400/80" />
                      ) : (
                        <Table2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSelected ? 'text-indigo-300' : 'text-zinc-500'
                          }`}
                        />
                      )}

                      <span className="min-w-0 flex-1 truncate">{tbl.name}</span>

                      {tbl.type === 'view' && (
                        <span className="shrink-0 rounded bg-cyan-500/12 px-1 py-px font-mono text-[8.5px] font-semibold text-cyan-300 group-hover:hidden">
                          VISTA
                        </span>
                      )}

                      {tbl.type === 'table' && rowBadge && (
                        <span className="shrink-0 font-mono text-[10px] text-zinc-600 tabular-nums group-hover:hidden">
                          {rowBadge}
                        </span>
                      )}

                      <button
                        type="button"
                        title="Ver estructura y restricciones"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenTableStructure(schema.name, tbl.name)
                        }}
                        className="hidden h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-white/10 hover:text-cyan-300 group-hover:flex"
                      >
                        <Layers className="h-3 w-3" />
                      </button>
                    </div>
                  )
                }

                return (
                  <div key={schema.name} className="flex flex-col">
                    <div
                      className={`group flex h-7 items-center gap-1 rounded-md px-1 text-xs font-medium transition-colors ${
                        isSchemaActive
                          ? 'bg-indigo-500/18 text-indigo-200'
                          : 'text-zinc-300 hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSchema(schema.name)}
                        title={isCollapsed ? 'Expandir esquema' : 'Contraer esquema'}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isCollapsed) toggleSchema(schema.name)
                          onOpenSchemaOverview(schema.name)
                        }}
                        title={`Abrir diagrama ER, vistas y restricciones de ${schema.name}`}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <Database className="h-3 w-3 shrink-0 text-indigo-400/80" />
                        <span className="truncate">{schema.name}</span>
                      </button>
                      <span className="shrink-0 rounded bg-white/[0.04] px-1.5 py-px font-mono text-[10px] text-zinc-500 tabular-nums group-hover:hidden">
                        {schema.tables.length}
                      </span>
                      <button
                        type="button"
                        title="Abrir diagrama ER del esquema"
                        onClick={() => onOpenSchemaOverview(schema.name)}
                        className="hidden h-5 w-5 shrink-0 items-center justify-center rounded text-indigo-300 hover:bg-indigo-500/20 group-hover:flex"
                      >
                        <GitFork className="h-3 w-3" />
                      </button>
                    </div>

                    {!isCollapsed && (
                      <div className="ml-3 flex flex-col gap-0.5 border-l border-white/[0.06] pl-2 pt-0.5">
                        {isNoSql ? (
                          schema.tables.map(renderItem)
                        ) : (
                          <>
                            {/* Tablas folder */}
                            {(() => {
                              const tablesKey = `${schema.name}\0tables`
                              const tablesCollapsed = !isSearching && collapsedFolders.has(tablesKey)
                              return (
                                <div className="flex flex-col">
                                  <button
                                    type="button"
                                    onClick={() => toggleFolder(tablesKey)}
                                    className="group flex h-6.5 items-center gap-1 rounded-md px-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
                                  >
                                    {tablesCollapsed ? (
                                      <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
                                    )}
                                    <Table2 className="h-3 w-3 shrink-0 text-indigo-400/80" />
                                    <span className="truncate">Tablas</span>
                                    <span className="ml-auto shrink-0 rounded bg-white/[0.04] px-1 py-px font-mono text-[9.5px] text-zinc-500 tabular-nums">
                                      {onlyTables.length}
                                    </span>
                                  </button>
                                  {!tablesCollapsed && (
                                    <div className="ml-2.5 flex flex-col gap-0.5 border-l border-white/[0.05] pl-1.5 pt-0.5">
                                      {onlyTables.length > 0 ? (
                                        onlyTables.map(renderItem)
                                      ) : (
                                        <span className="px-1.5 py-1 text-[10.5px] text-zinc-600">
                                          Sin tablas
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )
                            })()}

                            {/* Vistas folder */}
                            {(() => {
                              const viewsKey = `${schema.name}\0views`
                              const viewsCollapsed =
                                !isSearching &&
                                (collapsedFolders.has(viewsKey) ||
                                  (onlyViews.length === 0 && !collapsedFolders.has(`${viewsKey}:open`)))
                              const isViewsActive =
                                isSchemaActive && activeSchemaSubTab === 'views'
                              return (
                                <div className="flex flex-col">
                                  <div
                                    className={`group flex h-6.5 items-center gap-1 rounded-md px-1 text-[11px] font-medium transition-colors ${
                                      isViewsActive
                                        ? 'bg-cyan-500/15 text-cyan-200'
                                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (onlyViews.length === 0) {
                                          toggleFolder(`${viewsKey}:open`)
                                        } else {
                                          toggleFolder(viewsKey)
                                        }
                                      }}
                                      title={viewsCollapsed ? 'Expandir vistas' : 'Contraer vistas'}
                                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 hover:text-zinc-200"
                                    >
                                      {viewsCollapsed ? (
                                        <ChevronRight className="h-3 w-3" />
                                      ) : (
                                        <ChevronDown className="h-3 w-3" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onOpenSchemaOverview(schema.name, 'views')}
                                      title={`Ver todas las vistas de ${schema.name}`}
                                      className="flex min-w-0 flex-1 items-center gap-1 text-left"
                                    >
                                      <Eye className="h-3 w-3 shrink-0 text-cyan-400/80" />
                                      <span className="truncate">Vistas</span>
                                    </button>
                                    <span className="shrink-0 rounded bg-white/[0.04] px-1 py-px font-mono text-[9.5px] text-zinc-500 tabular-nums">
                                      {onlyViews.length}
                                    </span>
                                  </div>
                                  {!viewsCollapsed && (
                                    <div className="ml-2.5 flex flex-col gap-0.5 border-l border-white/[0.05] pl-1.5 pt-0.5">
                                      {onlyViews.length > 0 ? (
                                        onlyViews.map(renderItem)
                                      ) : (
                                        <span className="px-1.5 py-1 text-[10.5px] text-zinc-600">
                                          Sin vistas
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )
                            })()}

                            {/* Restricciones folder */}
                            {(() => {
                              const details = schemaDetailsBySchema[schema.name]
                              const allConstraints = details?.constraints ?? []
                              const q = search.trim().toLowerCase()
                              const visibleConstraints = isSearching
                                ? allConstraints.filter(
                                    (c) =>
                                      c.name.toLowerCase().includes(q) ||
                                      c.table.toLowerCase().includes(q) ||
                                      c.columns.some((col) => col.toLowerCase().includes(q))
                                  )
                                : allConstraints
                              const constraintsExpanded =
                                expandedConstraintFolders.has(schema.name) ||
                                (isSearching && visibleConstraints.length > 0)
                              const isConstraintsActive =
                                isSchemaActive && activeSchemaSubTab === 'constraints'

                              return (
                                <div className="flex flex-col">
                                  <div
                                    className={`group flex h-6.5 items-center gap-1 rounded-md px-1 text-[11px] font-medium transition-colors ${
                                      isConstraintsActive
                                        ? 'bg-emerald-500/15 text-emerald-200'
                                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => toggleConstraintsFolder(schema.name)}
                                      title={
                                        constraintsExpanded
                                          ? 'Contraer restricciones'
                                          : 'Expandir restricciones'
                                      }
                                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 hover:text-zinc-200"
                                    >
                                      {constraintsExpanded ? (
                                        <ChevronDown className="h-3 w-3" />
                                      ) : (
                                        <ChevronRight className="h-3 w-3" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenSchemaOverview(schema.name, 'constraints')
                                      }
                                      title={`Ver todas las restricciones de ${schema.name}`}
                                      className="flex min-w-0 flex-1 items-center gap-1 text-left"
                                    >
                                      <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400/80" />
                                      <span className="truncate">Restricciones</span>
                                    </button>
                                    {details && (
                                      <span className="shrink-0 rounded bg-white/[0.04] px-1 py-px font-mono text-[9.5px] text-zinc-500 tabular-nums">
                                        {allConstraints.length}
                                      </span>
                                    )}
                                  </div>
                                  {constraintsExpanded && (
                                    <div className="ml-2.5 flex flex-col gap-0.5 border-l border-white/[0.05] pl-1.5 pt-0.5">
                                      {!details ? (
                                        <span className="flex items-center gap-1.5 px-1.5 py-1 text-[10.5px] text-zinc-500">
                                          <Loader2 className="h-2.5 w-2.5 animate-spin text-emerald-400" />
                                          Cargando...
                                        </span>
                                      ) : visibleConstraints.length === 0 ? (
                                        <span className="px-1.5 py-1 text-[10.5px] text-zinc-600">
                                          Sin restricciones
                                        </span>
                                      ) : (
                                        visibleConstraints.map((c, idx) => {
                                          const cBadge = CONSTRAINT_SHORT_BADGE[c.type]
                                          return (
                                            <button
                                              key={`${c.table}.${c.name}.${idx}`}
                                              type="button"
                                              onClick={() =>
                                                onOpenTableStructure(schema.name, c.table)
                                              }
                                              title={`${c.type} en ${c.table} (${c.columns.join(', ')})`}
                                              className="flex h-6.5 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
                                            >
                                              <span
                                                className={`inline-flex w-6 shrink-0 items-center justify-center rounded border py-px font-mono text-[8px] font-bold ${cBadge.className}`}
                                              >
                                                {cBadge.code}
                                              </span>
                                              <span className="min-w-0 flex-1 truncate font-mono">
                                                {c.name}
                                              </span>
                                              <span className="shrink-0 truncate text-[9.5px] text-zinc-600">
                                                {c.table}
                                              </span>
                                            </button>
                                          )
                                        })
                                      )}
                                    </div>
                                  )}
                                </div>
                              )
                            })()}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}
