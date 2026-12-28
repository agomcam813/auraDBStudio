import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CalendarClock,
  Check,
  Copy,
  Database,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Table2,
  Users,
  Zap
} from 'lucide-react'
import type { DatabaseAdminInfo, DatabaseAutoEventInfo, DbDialect } from '@shared/types'

export type AdminSection = 'storage' | 'roles' | 'events'

export interface DatabaseAdminPaneProps {
  connectionName: string
  dialect: DbDialect
  info: DatabaseAdminInfo | null
  loading?: boolean
  error?: string | null
  initialSection?: AdminSection
  onRefresh: () => void
  onOpenTableData: (schema: string, table: string) => void
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'N/D'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}

const EVENT_KIND_LABEL: Record<DatabaseAutoEventInfo['kind'], { label: string; cls: string }> = {
  trigger: {
    label: 'Trigger',
    cls: 'border-amber-400/25 bg-amber-500/12 text-amber-300'
  },
  event_trigger: {
    label: 'Event Trigger',
    cls: 'border-violet-400/25 bg-violet-500/12 text-violet-300'
  },
  cron_job: {
    label: 'Cron Job',
    cls: 'border-cyan-400/25 bg-cyan-500/12 text-cyan-300'
  },
  scheduled_event: {
    label: 'Evento Programado',
    cls: 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
  }
}

export const DatabaseAdminPane: React.FC<DatabaseAdminPaneProps> = ({
  connectionName,
  dialect,
  info,
  loading = false,
  error = null,
  initialSection = 'storage',
  onRefresh,
  onOpenTableData
}) => {
  const [section, setSection] = useState<AdminSection>(initialSection)
  const [search, setSearch] = useState('')
  const [hideSystemRoles, setHideSystemRoles] = useState(true)
  const [eventFilter, setEventFilter] = useState<'all' | 'triggers' | 'scheduled'>('all')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  const storage = info?.storage
  const roles = info?.roles ?? []
  const events = info?.events ?? []

  const totalDataBytes = useMemo(
    () => (storage?.tables ?? []).reduce((sum, t) => sum + t.dataBytes, 0),
    [storage]
  )
  const totalIndexBytes = useMemo(
    () => (storage?.tables ?? []).reduce((sum, t) => sum + t.indexBytes, 0),
    [storage]
  )
  const maxTableBytes = useMemo(
    () => Math.max(1, ...(storage?.tables ?? []).map((t) => t.totalBytes)),
    [storage]
  )

  const diskUsedPct = useMemo(() => {
    if (!storage || storage.totalCapacityBytes === null || storage.freeBytes === null) return null
    if (storage.totalCapacityBytes <= 0) return null
    const usedOnDisk = storage.totalCapacityBytes - storage.freeBytes
    return Math.min(100, Math.max(0, (usedOnDisk / storage.totalCapacityBytes) * 100))
  }, [storage])

  const q = search.trim().toLowerCase()

  const filteredRoles = useMemo(() => {
    return roles.filter((r) => {
      if (hideSystemRoles && r.isSystem) return false
      if (!q) return true
      return (
        r.name.toLowerCase().includes(q) || r.memberOf.some((m) => m.toLowerCase().includes(q))
      )
    })
  }, [roles, hideSystemRoles, q])

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (eventFilter === 'triggers' && e.kind !== 'trigger' && e.kind !== 'event_trigger') {
        return false
      }
      if (eventFilter === 'scheduled' && e.kind !== 'cron_job' && e.kind !== 'scheduled_event') {
        return false
      }
      if (!q) return true
      return (
        e.name.toLowerCase().includes(q) ||
        (e.target ?? '').toLowerCase().includes(q) ||
        (e.definition ?? '').toLowerCase().includes(q)
      )
    })
  }, [events, eventFilter, q])

  const copySql = (id: string, sql: string) => {
    void navigator.clipboard.writeText(sql)
    setCopiedId(id)
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500)
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian-950 animate-fade-in">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-obsidian-900/90 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/12 text-emerald-300">
            <HardDrive className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Administración BD · <span className="text-indigo-300">{connectionName}</span>
            </h2>
            <p className="text-[11px] text-zinc-500">
              Espacio disponible, roles y permisos, triggers y eventos automáticos ({dialect.toUpperCase()})
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex h-7.5 items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refrescar
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-obsidian-900/60 px-4">
        <div className="flex items-center gap-1">
          {[
            {
              id: 'storage' as const,
              label: 'Espacio y Almacenamiento',
              icon: HardDrive,
              count: storage ? formatBytes(storage.usedBytes) : '—'
            },
            {
              id: 'roles' as const,
              label: 'Roles y Usuarios',
              icon: Users,
              count: String(roles.length)
            },
            {
              id: 'events' as const,
              label: 'Eventos Automáticos',
              icon: CalendarClock,
              count: String(events.length)
            }
          ].map((tab) => {
            const Icon = tab.icon
            const active = section === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`relative flex h-9 items-center gap-1.5 px-3 text-xs font-medium transition-colors ${
                  active ? 'text-emerald-200' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-emerald-400' : ''}`} />
                {tab.label}
                <span className="rounded bg-white/[0.05] px-1.5 py-px font-mono text-[10px] text-zinc-400 tabular-nums">
                  {tab.count}
                </span>
                {active && (
                  <span className="absolute inset-x-1 bottom-0 h-[2px] rounded-full bg-emerald-400" />
                )}
              </button>
            )
          })}
        </div>

        {(section === 'roles' || section === 'events') && (
          <div className="relative py-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar..."
              className="h-7 w-44 rounded-md border border-white/[0.08] bg-obsidian-950 pr-2.5 pl-8 text-xs text-zinc-200 placeholder-zinc-600 outline-none focus:border-emerald-400/50"
            />
          </div>
        )}
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {error ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold text-rose-300">Error cargando información de BD</p>
              <p className="mt-0.5 text-rose-200/80">{error}</p>
            </div>
          </div>
        ) : loading && !info ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            Consultando espacio, roles y eventos automáticos...
          </div>
        ) : section === 'storage' && storage ? (
          <div className="space-y-4">
            {/* KPI Cards */}
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900/75 p-4">
                <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
                  <span>Espacio usado por la BD</span>
                  <Database className="h-4 w-4 text-indigo-400" />
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold text-zinc-100 tabular-nums">
                  {formatBytes(storage.usedBytes)}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">
                  Base: <span className="font-mono text-zinc-300">{storage.databaseName}</span>
                  {storage.tablespaceName ? ` · Tablespace: ${storage.tablespaceName}` : ''}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900/75 p-4">
                <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
                  <span>Espacio libre restante</span>
                  <HardDrive className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold text-emerald-300 tabular-nums">
                  {storage.freeBytes !== null ? formatBytes(storage.freeBytes) : 'No expuesto'}
                </div>
                {diskUsedPct !== null && storage.totalCapacityBytes !== null ? (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className={`h-full rounded-full ${
                          diskUsedPct > 85
                            ? 'bg-rose-400'
                            : diskUsedPct > 70
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                        }`}
                        style={{ width: `${diskUsedPct}%` }}
                      />
                    </div>
                    <div className="text-[10.5px] text-zinc-500 tabular-nums">
                      Disco local: {diskUsedPct.toFixed(1)}% ocupado de{' '}
                      {formatBytes(storage.totalCapacityBytes)}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-[10.5px] text-zinc-500">
                    {storage.freeSource === 'engine_free'
                      ? 'Espacio libre interno reportado por el motor'
                      : 'Servidor remoto: no expone espacio de disco del SO'}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900/75 p-4">
                <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
                  <span>Datos vs Índices</span>
                  <Sparkles className="h-4 w-4 text-violet-400" />
                </div>
                <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums">
                  <span className="text-xl font-semibold text-indigo-300">
                    {formatBytes(totalDataBytes)}
                  </span>
                  <span className="text-xs text-zinc-500">/</span>
                  <span className="text-xl font-semibold text-cyan-300">
                    {formatBytes(totalIndexBytes)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-zinc-500">
                  {storage.tables.length} tablas medidas
                </div>
              </div>
            </div>

            {/* Table breakdown */}
            <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/70">
              <div className="border-b border-white/[0.07] bg-white/[0.02] px-4 py-2.5 text-xs font-semibold text-zinc-200">
                Desglose por tabla
              </div>
              {storage.tables.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-zinc-500">
                  Sin datos de tamaño por tabla disponibles.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.07] text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase">
                        <th className="px-4 py-2.5">Tabla</th>
                        <th className="px-3 py-2.5 text-right">Filas est.</th>
                        <th className="px-3 py-2.5 text-right">Datos</th>
                        <th className="px-3 py-2.5 text-right">Índices</th>
                        <th className="px-3 py-2.5 text-right">Total</th>
                        <th className="w-48 px-4 py-2.5">Proporción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {storage.tables.map((t) => {
                        const pct = Math.max(2, (t.totalBytes / maxTableBytes) * 100)
                        return (
                          <tr
                            key={`${t.schema}.${t.name}`}
                            className="transition-colors hover:bg-white/[0.03]"
                          >
                            <td className="px-4 py-2">
                              <button
                                type="button"
                                onClick={() => onOpenTableData(t.schema, t.name)}
                                className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-indigo-300 hover:underline"
                              >
                                <Table2 className="h-3.5 w-3.5 text-zinc-500" />
                                <span className="text-zinc-500">{t.schema}.</span>
                                {t.name}
                              </button>
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] text-zinc-400 tabular-nums">
                              {typeof t.rowEstimate === 'number'
                                ? t.rowEstimate.toLocaleString('es-ES')
                                : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] text-zinc-300 tabular-nums">
                              {formatBytes(t.dataBytes)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] text-cyan-300 tabular-nums">
                              {formatBytes(t.indexBytes)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] font-semibold text-zinc-100 tabular-nums">
                              {formatBytes(t.totalBytes)}
                            </td>
                            <td className="px-4 py-2">
                              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : section === 'roles' ? (
          <div className="space-y-3">
            {roles.some((r) => r.isSystem) && (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
                <input
                  type="checkbox"
                  checked={hideSystemRoles}
                  onChange={(e) => setHideSystemRoles(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-zinc-700 bg-obsidian-900 accent-emerald-500"
                />
                Ocultar roles internos del sistema (pg_*)
              </label>
            )}

            <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/70">
              {filteredRoles.length === 0 ? (
                <div className="flex h-40 flex-col items-center justify-center gap-2 text-xs text-zinc-500">
                  <Users className="h-7 w-7 text-zinc-700" />
                  <p>No se encontraron roles visibles.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.07] text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase">
                        <th className="px-4 py-2.5">Rol / Usuario</th>
                        <th className="px-3 py-2.5">Permisos</th>
                        <th className="px-3 py-2.5">Miembro de</th>
                        <th className="px-3 py-2.5 text-right">Límite conex.</th>
                        <th className="px-4 py-2.5">Expira</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {filteredRoles.map((r) => (
                        <tr key={r.name} className="transition-colors hover:bg-white/[0.03]">
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <Shield
                                className={`h-3.5 w-3.5 ${
                                  r.isSuperuser ? 'text-amber-400' : 'text-zinc-500'
                                }`}
                              />
                              <span className="font-mono font-medium text-zinc-100">{r.name}</span>
                              {r.isSystem && (
                                <span className="rounded bg-white/[0.06] px-1.5 py-px text-[9.5px] text-zinc-400">
                                  sistema
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {r.isSuperuser && (
                                <span className="rounded-full border border-amber-400/25 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                  SUPERUSER
                                </span>
                              )}
                              {r.canLogin && (
                                <span className="rounded-full border border-emerald-400/25 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  LOGIN
                                </span>
                              )}
                              {r.canCreateDb && (
                                <span className="rounded-full border border-indigo-400/25 bg-indigo-500/12 px-2 py-0.5 text-[10px] text-indigo-300">
                                  CREATEDB
                                </span>
                              )}
                              {r.canCreateRole && (
                                <span className="rounded-full border border-violet-400/25 bg-violet-500/12 px-2 py-0.5 text-[10px] text-violet-300">
                                  CREATEROLE
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-400">
                            {r.memberOf.length > 0 ? r.memberOf.join(', ') : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-[11px] text-zinc-400 tabular-nums">
                            {r.connectionLimit === undefined || r.connectionLimit < 0
                              ? 'Ilimitado'
                              : r.connectionLimit}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                            {r.validUntil ? r.validUntil.slice(0, 10) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Automatic Events section */
          <div className="space-y-3">
            {info?.schedulerNote && (
              <div className="flex items-center gap-2 rounded-lg border border-indigo-400/20 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200">
                <Zap className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                <span>{info.schedulerNote}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos', count: events.length },
                  {
                    id: 'triggers',
                    label: 'Triggers',
                    count: events.filter((e) => e.kind === 'trigger' || e.kind === 'event_trigger')
                      .length
                  },
                  {
                    id: 'scheduled',
                    label: 'Jobs / Eventos programados',
                    count: events.filter(
                      (e) => e.kind === 'cron_job' || e.kind === 'scheduled_event'
                    ).length
                  }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setEventFilter(f.id)}
                  className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                    eventFilter === f.id
                      ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                      : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:bg-white/[0.06]'
                  }`}
                >
                  {f.label}
                  <span className="font-mono text-[10px] opacity-75 tabular-nums">{f.count}</span>
                </button>
              ))}
            </div>

            {filteredEvents.length === 0 ? (
              <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-obsidian-900/40 text-xs text-zinc-500">
                <CalendarClock className="h-7 w-7 text-zinc-700" />
                <p>No hay triggers ni eventos automáticos registrados.</p>
              </div>
            ) : (
              <div className="grid gap-2.5">
                {filteredEvents.map((ev, idx) => {
                  const meta = EVENT_KIND_LABEL[ev.kind]
                  const copyKey = `ev-${ev.name}-${idx}`
                  return (
                    <div
                      key={copyKey}
                      className="overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/75"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}
                          >
                            {meta.label}
                          </span>
                          <span className="font-mono text-xs font-semibold text-zinc-100">
                            {ev.name}
                          </span>
                          {ev.target && (
                            <span className="rounded bg-white/[0.05] px-1.5 py-px font-mono text-[10.5px] text-indigo-300">
                              {ev.target}
                            </span>
                          )}
                          <span className="font-mono text-[10.5px] text-zinc-400">
                            {ev.timingOrSchedule} · {ev.event}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              ev.enabled
                                ? 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
                                : 'border-zinc-700 bg-zinc-800/80 text-zinc-400'
                            }`}
                          >
                            {ev.enabled ? 'Activo' : 'Inactivo'}
                          </span>
                          {ev.definition && (
                            <button
                              type="button"
                              onClick={() => copySql(copyKey, ev.definition!)}
                              className="flex h-6.5 items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 text-[10.5px] text-zinc-300 hover:bg-white/[0.08]"
                            >
                              {copiedId === copyKey ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              SQL
                            </button>
                          )}
                        </div>
                      </div>
                      {ev.definition && (
                        <pre className="max-h-36 overflow-auto border-t border-white/[0.06] bg-obsidian-950 px-3.5 py-2.5 font-mono text-[11px] text-zinc-300">
                          {ev.definition}
                        </pre>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
