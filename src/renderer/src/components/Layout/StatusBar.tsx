import React from 'react'
import { AlertCircle, CheckCircle2, Clock, HardDrive, Rows3, Server, Sparkles } from 'lucide-react'
import type { AppUpdateStatus, ConnectionConfig, DbDialect } from '@shared/types'
import { formatBytes } from '../AdminView/DatabaseAdminPane'

export interface StatusBarProps {
  connection: ConnectionConfig | null
  connected: boolean
  serverVersion?: string
  latencyMs?: number
  rowCount?: number
  usedBytes?: number
  freeBytes?: number | null
  updateStatus?: AppUpdateStatus | null
  onOpenAdmin?: () => void
  onOpenUpdates?: () => void
  lastActionMessage?: string
  lastActionError?: string | null
}

const DIALECT_META: Record<DbDialect, { label: string; className: string }> = {
  postgres: {
    label: 'PG',
    className: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/25'
  },
  mysql: {
    label: 'MY',
    className: 'bg-amber-500/15 text-amber-300 border-amber-400/25'
  },
  sqlite: {
    label: 'SQ',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
  },
  mongodb: {
    label: 'MG',
    className: 'bg-lime-500/15 text-lime-300 border-lime-400/25'
  }
}

export const StatusBar: React.FC<StatusBarProps> = ({
  connection,
  connected,
  serverVersion,
  latencyMs,
  rowCount,
  usedBytes,
  freeBytes,
  updateStatus,
  onOpenAdmin,
  onOpenUpdates,
  lastActionMessage,
  lastActionError
}) => {
  const hasUpdateBadge =
    updateStatus?.state === 'available' || updateStatus?.state === 'downloaded'
  const dialectInfo = connection ? DIALECT_META[connection.dialect] : null

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between gap-4 border-t border-white/[0.07] bg-obsidian-950 px-3 text-[11px] text-zinc-400 select-none">
      {/* Left: connection & metrics */}
      <div className="flex min-w-0 items-center gap-3 overflow-hidden">
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full ${
              connected
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                : 'bg-zinc-600'
            }`}
          />
          <span className={connected ? 'font-medium text-zinc-200' : 'text-zinc-500'}>
            {connection ? connection.name : 'Sin conexión'}
          </span>
        </div>

        {dialectInfo && (
          <span
            className={`shrink-0 rounded border px-1.5 py-[1px] font-mono text-[10px] font-semibold tracking-wider ${dialectInfo.className}`}
          >
            {dialectInfo.label}
          </span>
        )}

        {serverVersion && connected && (
          <div
            title={serverVersion}
            className="hidden min-w-0 items-center gap-1 text-zinc-500 md:flex"
          >
            <Server className="h-3 w-3 shrink-0" />
            <span className="max-w-[190px] truncate">{serverVersion}</span>
          </div>
        )}

        {typeof latencyMs === 'number' && connected && (
          <div className="flex shrink-0 items-center gap-1 text-zinc-400 tabular-nums">
            <Clock className="h-3 w-3 text-zinc-500" />
            <span>{latencyMs} ms</span>
          </div>
        )}

        {typeof rowCount === 'number' && (
          <div className="flex shrink-0 items-center gap-1 text-zinc-400 tabular-nums">
            <Rows3 className="h-3 w-3 text-zinc-500" />
            <span>
              {rowCount.toLocaleString('es-ES')} {rowCount === 1 ? 'fila' : 'filas'}
            </span>
          </div>
        )}

        {typeof usedBytes === 'number' && connected && (
          <button
            type="button"
            onClick={onOpenAdmin}
            title="Ver almacenamiento, roles y eventos de la BD"
            className="hidden shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-emerald-300 xl:flex tabular-nums"
          >
            <HardDrive className="h-3 w-3 text-emerald-400/80" />
            <span>
              BD: {formatBytes(usedBytes)}
              {freeBytes !== null && freeBytes !== undefined
                ? ` · Libre: ${formatBytes(freeBytes)}`
                : ''}
            </span>
          </button>
        )}

        {(lastActionError || lastActionMessage) && (
          <div className="h-3 w-px shrink-0 bg-white/[0.08]" />
        )}

        {lastActionError ? (
          <div
            title={lastActionError}
            className="flex min-w-0 items-center gap-1 text-rose-400"
          >
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span className="truncate">{lastActionError}</span>
          </div>
        ) : lastActionMessage ? (
          <div
            title={lastActionMessage}
            className="flex min-w-0 items-center gap-1 text-emerald-400/90"
          >
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span className="truncate">{lastActionMessage}</span>
          </div>
        ) : null}
      </div>

      {/* Right: compact shortcut hints & version/update button */}
      <div className="flex shrink-0 items-center gap-3 text-[10.5px] text-zinc-500">
        <div className="hidden items-center gap-3 lg:flex">
          <span className="flex items-center gap-1">
            <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1 py-px font-mono text-[10px] text-zinc-400">
              Ctrl+Enter
            </kbd>
            Ejecutar
          </span>
          <span className="flex items-center gap-1">
            <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1 py-px font-mono text-[10px] text-zinc-400">
              Ctrl+S
            </kbd>
            Guardar
          </span>
          <span className="flex items-center gap-1">
            <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1 py-px font-mono text-[10px] text-zinc-400">
              Ctrl+N
            </kbd>
            SQL
          </span>
        </div>

        {onOpenUpdates && (
          <button
            type="button"
            onClick={onOpenUpdates}
            title="Comprobar actualizaciones"
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
              hasUpdateBadge
                ? 'bg-emerald-500/20 font-semibold text-emerald-300 hover:bg-emerald-500/30'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
            }`}
          >
            {hasUpdateBadge && <Sparkles className="h-2.5 w-2.5" />}
            <span>v{updateStatus?.currentVersion ?? '0.1.0'}</span>
          </button>
        )}
      </div>
    </footer>
  )
}
