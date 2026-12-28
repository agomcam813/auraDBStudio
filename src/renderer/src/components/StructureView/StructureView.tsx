import React from 'react'
import {
  AlertCircle,
  Eye,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Palette,
  RefreshCw,
  ShieldCheck,
  Table2,
  Zap
} from 'lucide-react'
import type { ColumnMeta, ConstraintInfo } from '@shared/types'

export interface StructureViewProps {
  schema: string
  table: string
  columns: ColumnMeta[]
  constraints?: ConstraintInfo[]
  viewDefinition?: string | null
  loading?: boolean
  error?: string | null
  onRefresh: () => void
  onOpenData: () => void
}

const COLOR_COLUMN_REGEX =
  /(color|colour|hex|rgb|hsl|tint|shade|accent|bg|background|foreground|fg|fill|stroke|palette|swatch|theme|status_color)/i

export const StructureView: React.FC<StructureViewProps> = ({
  schema,
  table,
  columns,
  constraints = [],
  viewDefinition = null,
  loading = false,
  error = null,
  onRefresh,
  onOpenData
}) => {
  const pkCount = columns.filter((c) => c.isPrimaryKey).length
  const colorCount = columns.filter((c) => COLOR_COLUMN_REGEX.test(c.name)).length

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian-950 animate-fade-in">
      {/* Header toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-obsidian-900/80 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/20 bg-cyan-500/10 text-cyan-400">
            <Layers className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
              <span className="text-zinc-500 font-normal">{schema}.</span>
              <span className="truncate">{table}</span>
            </div>
            <div className="flex items-center gap-2.5 text-[11px] text-zinc-500">
              <span>{columns.length} columnas</span>
              {pkCount > 0 && (
                <span className="flex items-center gap-1 text-amber-400/90">
                  <KeyRound className="h-2.5 w-2.5" />
                  {pkCount} PK
                </span>
              )}
              {colorCount > 0 && (
                <span className="flex items-center gap-1 text-fuchsia-300/90">
                  <Palette className="h-2.5 w-2.5" />
                  {colorCount} {colorCount === 1 ? 'color detectado' : 'colores detectados'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refrescar
          </button>
          <button
            type="button"
            onClick={onOpenData}
            className="flex h-8 items-center gap-1.5 rounded-md border border-indigo-400/30 bg-indigo-500/20 px-3 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/30 hover:text-white"
          >
            <Table2 className="h-3.5 w-3.5" />
            Ver datos
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {error ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold text-rose-300">Error al cargar la estructura</p>
              <p className="mt-0.5 text-rose-200/80">{error}</p>
            </div>
          </div>
        ) : loading && columns.length === 0 ? (
          <div className="flex h-48 items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Cargando columnas de {schema}.{table}...
          </div>
        ) : columns.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-xs text-zinc-500">
            <Layers className="h-7 w-7 text-zinc-700" />
            <p>No se encontraron columnas para esta tabla.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/70">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-white/[0.025] text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                    <th className="w-10 px-3 py-2.5 text-center">#</th>
                    <th className="px-3.5 py-2.5">Columna</th>
                    <th className="px-3.5 py-2.5">Tipo de dato</th>
                    <th className="px-3.5 py-2.5">Nulable</th>
                    <th className="px-3.5 py-2.5">Valor por defecto</th>
                    <th className="px-3.5 py-2.5">Atributos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {columns.map((col, idx) => {
                    const isColor = COLOR_COLUMN_REGEX.test(col.name)
                    const colUniqueSingle = constraints.some(
                      (c) =>
                        c.type === 'UNIQUE' &&
                        !c.isPartial &&
                        c.columns.length === 1 &&
                        c.columns[0] === col.name
                    )
                    const colCompositeUnique = constraints.filter(
                      (c) =>
                        c.type === 'UNIQUE' &&
                        c.columns.length > 1 &&
                        c.columns.includes(col.name)
                    )
                    const colFk = constraints.find(
                      (c) => c.type === 'FOREIGN KEY' && c.columns.includes(col.name)
                    )
                    return (
                      <tr
                        key={col.name}
                        className="transition-colors hover:bg-white/[0.03]"
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-[11px] text-zinc-600 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-2">
                            {col.isPrimaryKey ? (
                              <span
                                title="Clave primaria (PK)"
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-amber-400/25 bg-amber-500/15 text-amber-300"
                              >
                                <KeyRound className="h-3 w-3" />
                              </span>
                            ) : (
                              <span className="inline-block h-5 w-5 shrink-0" />
                            )}
                            <span className="font-mono font-medium text-zinc-100">
                              {col.name}
                            </span>
                            {col.comment && (
                              <span
                                title={col.comment}
                                className="max-w-[180px] truncate text-[11px] text-zinc-500"
                              >
                                · {col.comment}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="inline-flex items-center rounded-md border border-indigo-400/20 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
                            {col.dataType}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5">
                          {col.nullable ? (
                            <span className="inline-flex items-center rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-400">
                              NULL
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md border border-rose-400/20 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                              NOT NULL
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px]">
                          {col.defaultValue !== null ? (
                            <span className="rounded bg-white/[0.04] px-1.5 py-0.5 text-zinc-300">
                              {col.defaultValue}
                            </span>
                          ) : (
                            <span className="text-zinc-600">—</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {col.isPrimaryKey && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-500/12 px-2 py-0.5 text-[10.5px] font-medium text-amber-300">
                                <KeyRound className="h-2.5 w-2.5" />
                                PK
                              </span>
                            )}
                            {colUniqueSingle && !col.isPrimaryKey && (
                              <span className="inline-flex items-center rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-300">
                                UNIQUE
                              </span>
                            )}
                            {!colUniqueSingle && colCompositeUnique.length > 0 && (
                              <span
                                title={`UNIQUE compuesto: ${colCompositeUnique.map((u) => `(${u.columns.join(', ')})`).join(', ')}`}
                                className="inline-flex items-center rounded-full border border-dashed border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10.5px] font-medium text-cyan-200"
                              >
                                UNIQUE+
                              </span>
                            )}
                            {colFk && (
                              <span
                                title={`Referencia a ${colFk.foreignTable ?? ''}`}
                                className="inline-flex items-center gap-1 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 text-[10.5px] font-medium text-indigo-300"
                              >
                                <Link2 className="h-2.5 w-2.5" />
                                FK{colFk.foreignTable ? ` → ${colFk.foreignTable}` : ''}
                              </span>
                            )}
                            {col.isAutoIncrement && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/25 bg-cyan-500/12 px-2 py-0.5 text-[10.5px] font-medium text-cyan-300">
                                <Zap className="h-2.5 w-2.5" />
                                Auto-increment
                              </span>
                            )}
                            {isColor && (
                              <span
                                title="Se mostrará con vista previa y selector de color inteligente en la grilla"
                                className="inline-flex items-center gap-1 rounded-full border border-fuchsia-400/25 bg-gradient-to-r from-fuchsia-500/15 via-violet-500/15 to-cyan-500/15 px-2 py-0.5 text-[10.5px] font-medium text-fuchsia-200"
                              >
                                <Palette className="h-2.5 w-2.5" />
                                Color detectado
                              </span>
                            )}
                            {!col.isPrimaryKey &&
                              !colUniqueSingle &&
                              colCompositeUnique.length === 0 &&
                              !colFk &&
                              !col.isAutoIncrement &&
                              !isColor && (
                                <span className="text-zinc-600">—</span>
                              )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Constraints section */}
        {constraints.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/70">
            <div className="flex items-center gap-2 border-b border-white/[0.07] bg-white/[0.025] px-4 py-2.5 text-xs font-semibold text-zinc-200">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Restricciones ({constraints.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.07] text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase">
                    <th className="px-3.5 py-2">Tipo</th>
                    <th className="px-3.5 py-2">Nombre</th>
                    <th className="px-3.5 py-2">Columnas</th>
                    <th className="px-3.5 py-2">Referencia / Definición</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {constraints.map((c, idx) => (
                    <tr key={`${c.name}-${idx}`} className="hover:bg-white/[0.03]">
                      <td className="whitespace-nowrap px-3.5 py-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            c.type === 'PRIMARY KEY'
                              ? 'border-amber-400/25 bg-amber-500/12 text-amber-300'
                              : c.type === 'FOREIGN KEY'
                                ? 'border-indigo-400/25 bg-indigo-500/12 text-indigo-300'
                                : c.type === 'UNIQUE'
                                  ? 'border-cyan-400/25 bg-cyan-500/12 text-cyan-300'
                                  : 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
                          }`}
                        >
                          {c.type === 'FOREIGN KEY' && <Link2 className="h-2.5 w-2.5" />}
                          {c.type}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[11px] text-zinc-200">{c.name}</td>
                      <td className="px-3.5 py-2 font-mono text-[11px] text-zinc-300">
                        {c.columns.length > 0 ? c.columns.join(', ') : '—'}
                      </td>
                      <td className="px-3.5 py-2 font-mono text-[11px] text-zinc-400">
                        {c.type === 'FOREIGN KEY' && c.foreignTable
                          ? `→ ${c.foreignSchema ? `${c.foreignSchema}.` : ''}${c.foreignTable}(${(c.foreignColumns ?? []).join(', ')})`
                          : c.definition || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* View SQL definition */}
        {viewDefinition && (
          <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/70">
            <div className="flex items-center gap-2 border-b border-white/[0.07] bg-white/[0.025] px-4 py-2.5 text-xs font-semibold text-zinc-200">
              <Eye className="h-3.5 w-3.5 text-cyan-400" />
              Definición SQL de la vista
            </div>
            <pre className="overflow-auto bg-obsidian-950 p-4 font-mono text-[11.5px] text-zinc-300">
              {viewDefinition}
            </pre>
          </div>
        )}
      </div>
    </div>
  )
}
