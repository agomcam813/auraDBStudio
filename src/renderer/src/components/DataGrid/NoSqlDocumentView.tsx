import React, { useMemo, useState } from 'react'
import {
  AlertCircle,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Pencil,
  Search,
  Trash2,
  X
} from 'lucide-react'
import { detectCellColor } from '../../utils/colorUtils'

export interface NoSqlDocumentRow {
  rowKey: string
  doc: Record<string, unknown>
  isDraft?: boolean
  isDeleted?: boolean
  modifiedCols?: Set<string>
}

export interface NoSqlDocumentViewProps {
  rows: NoSqlDocumentRow[]
  primaryKeys: string[]
  editable?: boolean
  nativeObjects?: boolean
  onStageDocumentChange?: (
    rowKey: string,
    updatedFields: Record<string, unknown>,
    isDraft: boolean
  ) => void
  onToggleDeleteRow?: (rowKey: string) => void
}

function tryExpandJsonString(value: unknown): { expanded: unknown; wasJsonString: boolean } {
  if (typeof value !== 'string') return { expanded: value, wasJsonString: false }
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed !== null && typeof parsed === 'object') {
        return { expanded: parsed, wasJsonString: true }
      }
    } catch {
      return { expanded: value, wasJsonString: false }
    }
  }
  return { expanded: value, wasJsonString: false }
}

interface JsonNodeProps {
  fieldKey?: string
  value: unknown
  depth: number
  defaultExpanded: boolean
  modified?: boolean
  pathKey: string
  collapsedPaths: Set<string>
  onTogglePath: (path: string) => void
}

const JsonNode: React.FC<JsonNodeProps> = ({
  fieldKey,
  value,
  depth,
  modified = false,
  pathKey,
  collapsedPaths,
  onTogglePath
}) => {
  const isObj = value !== null && typeof value === 'object'
  const isArr = Array.isArray(value)
  const isCollapsed = collapsedPaths.has(pathKey)

  const colorInfo =
    !isObj && typeof value === 'string'
      ? detectCellColor(value, fieldKey ?? '')
      : null

  if (!isObj) {
    let valEl: React.ReactNode
    if (value === null || value === undefined) {
      valEl = <span className="italic text-slate-500">null</span>
    } else if (typeof value === 'boolean') {
      valEl = (
        <span className={value ? 'font-semibold text-emerald-300' : 'font-semibold text-rose-300'}>
          {String(value)}
        </span>
      )
    } else if (typeof value === 'number') {
      valEl = <span className="text-sky-300 tabular-nums">{String(value)}</span>
    } else if (colorInfo) {
      valEl = (
        <span className="inline-flex items-center gap-1.5 rounded border border-white/[0.08] bg-slate-900/80 px-1.5 py-px">
          <span
            className="bg-checkerboard relative inline-flex h-3 w-3 shrink-0 overflow-hidden rounded-[3px] border border-white/25"
            title={colorInfo.cssColor}
          >
            <span
              className="absolute inset-0"
              style={{ backgroundColor: colorInfo.cssColor }}
            />
          </span>
          <span className="text-emerald-300">"{String(value)}"</span>
        </span>
      )
    } else {
      valEl = <span className="break-all text-emerald-300">"{String(value)}"</span>
    }

    return (
      <div
        className={`flex items-start gap-1.5 rounded px-1.5 py-0.5 font-mono text-[11.5px] leading-5 ${
          modified ? 'bg-amber-500/15 ring-1 ring-inset ring-amber-500/35' : 'hover:bg-white/[0.03]'
        }`}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        {fieldKey !== undefined && (
          <span className="shrink-0 text-indigo-300">
            "{fieldKey}"<span className="text-slate-500">:</span>
          </span>
        )}
        <span className="min-w-0 flex-1">{valEl}</span>
      </div>
    )
  }

  const entries = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>)

  const openBracket = isArr ? '[' : '{'
  const closeBracket = isArr ? ']' : '}'
  const summary = isArr ? `${entries.length} items` : `${entries.length} campos`

  return (
    <div className={modified ? 'rounded bg-amber-500/10 ring-1 ring-inset ring-amber-500/30' : ''}>
      <button
        type="button"
        onClick={() => onTogglePath(pathKey)}
        className="flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left font-mono text-[11.5px] leading-5 hover:bg-white/[0.04]"
        style={{ paddingLeft: `${depth * 14 + 4}px` }}
      >
        {isCollapsed ? (
          <ChevronRight className="h-3 w-3 shrink-0 text-slate-500" />
        ) : (
          <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
        )}
        {fieldKey !== undefined && (
          <span className="text-indigo-300">
            "{fieldKey}"<span className="text-slate-500">:</span>
          </span>
        )}
        <span className="text-slate-400">{openBracket}</span>
        {isCollapsed && (
          <>
            <span className="rounded bg-slate-800/80 px-1.5 text-[10px] text-slate-400">
              {summary}
            </span>
            <span className="text-slate-400">{closeBracket}</span>
          </>
        )}
      </button>

      {!isCollapsed && (
        <div>
          {entries.map(([k, v]) => (
            <JsonNode
              key={`${pathKey}.${k}`}
              fieldKey={isArr ? undefined : k}
              value={v}
              depth={depth + 1}
              defaultExpanded={true}
              pathKey={`${pathKey}.${k}`}
              collapsedPaths={collapsedPaths}
              onTogglePath={onTogglePath}
            />
          ))}
          <div
            className="font-mono text-[11.5px] leading-5 text-slate-400"
            style={{ paddingLeft: `${depth * 14 + 20}px` }}
          >
            {closeBracket}
          </div>
        </div>
      )}
    </div>
  )
}

export const NoSqlDocumentView: React.FC<NoSqlDocumentViewProps> = ({
  rows,
  primaryKeys,
  editable = false,
  nativeObjects = false,
  onStageDocumentChange,
  onToggleDeleteRow
}) => {
  const [search, setSearch] = useState('')
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set())
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [jsonStringColsMap, setJsonStringColsMap] = useState<Record<string, Set<string>>>({})

  const preparedRows = useMemo(() => {
    return rows.map((row) => {
      const expandedDoc: Record<string, unknown> = {}
      const jsonStringCols = new Set<string>()
      for (const [k, v] of Object.entries(row.doc)) {
        if (!nativeObjects) {
          const { expanded, wasJsonString } = tryExpandJsonString(v)
          expandedDoc[k] = expanded
          if (wasJsonString) jsonStringCols.add(k)
        } else {
          expandedDoc[k] = v
        }
      }
      return { ...row, expandedDoc, jsonStringCols }
    })
  }, [rows, nativeObjects])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return preparedRows
    return preparedRows.filter((r) => JSON.stringify(r.expandedDoc).toLowerCase().includes(q))
  }, [preparedRows, search])

  const togglePath = (pathKey: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(pathKey)) next.delete(pathKey)
      else next.add(pathKey)
      return next
    })
  }

  const collapseAll = () => {
    const next = new Set<string>()
    for (const r of preparedRows) {
      for (const [k, v] of Object.entries(r.expandedDoc)) {
        if (v !== null && typeof v === 'object') {
          next.add(`${r.rowKey}.${k}`)
        }
      }
    }
    setCollapsedPaths(next)
  }

  const expandAll = () => {
    setCollapsedPaths(new Set())
  }

  const handleCopy = (rowKey: string, doc: Record<string, unknown>) => {
    void navigator.clipboard.writeText(JSON.stringify(doc, null, 2))
    setCopiedKey(rowKey)
    window.setTimeout(() => setCopiedKey((cur) => (cur === rowKey ? null : cur)), 1400)
  }

  const beginEditDoc = (row: (typeof preparedRows)[number]) => {
    setEditingKey(row.rowKey)
    setEditText(JSON.stringify(row.expandedDoc, null, 2))
    setEditError(null)
    setJsonStringColsMap((prev) => ({ ...prev, [row.rowKey]: row.jsonStringCols }))
  }

  const commitEditDoc = (row: (typeof preparedRows)[number]) => {
    try {
      const parsed = JSON.parse(editText) as unknown
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setEditError('El documento raíz debe ser un objeto JSON { ... }.')
        return
      }
      const nextObj = parsed as Record<string, unknown>
      const jsonStrCols = jsonStringColsMap[row.rowKey] ?? row.jsonStringCols
      const changed: Record<string, unknown> = {}

      for (const [k, v] of Object.entries(nextObj)) {
        const finalVal =
          !nativeObjects && jsonStrCols.has(k) && v !== null && typeof v === 'object'
            ? JSON.stringify(v)
            : v
        const original = row.doc[k]
        if (JSON.stringify(original) !== JSON.stringify(finalVal)) {
          changed[k] = finalVal
        }
      }

      if (Object.keys(changed).length > 0) {
        onStageDocumentChange?.(row.rowKey, changed, Boolean(row.isDraft))
      }
      setEditingKey(null)
      setEditError(null)
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'JSON inválido')
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian-950">
      {/* Sub-toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-obsidian-900/70 px-3 py-1.5">
        <div className="relative flex min-w-[200px] max-w-sm flex-1 items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar claves o valores en documentos..."
            className="h-7 w-full rounded-md border border-slate-700/80 bg-obsidian-950 pl-8 pr-7 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 text-slate-500 hover:text-slate-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <span className="font-mono tabular-nums">
            {filteredRows.length} {filteredRows.length === 1 ? 'documento' : 'documentos'}
          </span>
          <button
            type="button"
            onClick={expandAll}
            className="inline-flex h-6.5 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
          >
            <ChevronsUpDown className="h-3 w-3" />
            Expandir
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="inline-flex h-6.5 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
          >
            <ChevronsDownUp className="h-3 w-3" />
            Contraer
          </button>
        </div>
      </div>

      {/* Document cards */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-auto p-3">
        {filteredRows.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-slate-500">
            <Braces className="h-7 w-7 text-slate-600" />
            <p>Sin documentos que mostrar.</p>
          </div>
        ) : (
          filteredRows.map((row, idx) => {
            const pkSummary =
              primaryKeys.length > 0
                ? primaryKeys.map((pk) => `${pk}: ${String(row.doc[pk] ?? 'null')}`).join(' · ')
                : `Documento #${idx + 1}`
            const isEditing = editingKey === row.rowKey

            return (
              <div
                key={row.rowKey}
                className={`overflow-hidden rounded-xl border transition-colors ${
                  row.isDeleted
                    ? 'border-rose-500/40 bg-rose-500/10 opacity-70'
                    : row.isDraft
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : row.modifiedCols && row.modifiedCols.size > 0
                        ? 'border-amber-500/40 bg-obsidian-900'
                        : 'border-slate-800 bg-obsidian-900'
                }`}
              >
                {/* Card header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-obsidian-950/60 px-3 py-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Braces className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                    <span className="truncate font-mono text-[11px] font-semibold text-slate-200">
                      {pkSummary}
                    </span>
                    {row.isDraft && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-px font-mono text-[9.5px] font-semibold text-emerald-300">
                        NUEVO
                      </span>
                    )}
                    {row.isDeleted && (
                      <span className="rounded bg-rose-500/20 px-1.5 py-px font-mono text-[9.5px] font-semibold text-rose-300">
                        ELIMINAR
                      </span>
                    )}
                    {!row.isDeleted && row.modifiedCols && row.modifiedCols.size > 0 && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-px font-mono text-[9.5px] font-semibold text-amber-300">
                        {row.modifiedCols.size} edit.
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(row.rowKey, row.expandedDoc)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
                    >
                      {copiedKey === row.rowKey ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      JSON
                    </button>
                    {editable && !row.isDeleted && (
                      <button
                        type="button"
                        onClick={() => beginEditDoc(row)}
                        className="inline-flex h-6 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
                      >
                        <Pencil className="h-3 w-3 text-indigo-400" />
                        Editar
                      </button>
                    )}
                    {editable && onToggleDeleteRow && (
                      <button
                        type="button"
                        onClick={() => onToggleDeleteRow(row.rowKey)}
                        title={row.isDeleted ? 'Restaurar documento' : 'Marcar para eliminar'}
                        className="inline-flex h-6 items-center justify-center rounded border border-slate-700/80 bg-slate-900 px-1.5 text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Card body */}
                {isEditing ? (
                  <div className="space-y-2 p-2.5">
                    <textarea
                      value={editText}
                      onChange={(e) => {
                        setEditText(e.target.value)
                        setEditError(null)
                      }}
                      rows={Math.min(16, Math.max(5, editText.split('\n').length + 1))}
                      className="w-full rounded-lg border border-indigo-500/60 bg-obsidian-950 p-2.5 font-mono text-[11.5px] leading-relaxed text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500/50"
                      spellCheck={false}
                    />
                    {editError && (
                      <div className="flex items-center gap-1.5 rounded border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{editError}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingKey(null)
                          setEditError(null)
                        }}
                        className="h-7 rounded-md border border-slate-700 bg-slate-900 px-2.5 text-[11px] text-slate-300 hover:bg-slate-800"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => commitEditDoc(row)}
                        className="h-7 rounded-md bg-indigo-600 px-3 text-[11px] font-semibold text-white hover:bg-indigo-500"
                      >
                        Aplicar JSON
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-2">
                    {Object.entries(row.expandedDoc).map(([key, value]) => (
                      <JsonNode
                        key={`${row.rowKey}.${key}`}
                        fieldKey={key}
                        value={value}
                        depth={0}
                        defaultExpanded={true}
                        modified={row.modifiedCols?.has(key)}
                        pathKey={`${row.rowKey}.${key}`}
                        collapsedPaths={collapsedPaths}
                        onTogglePath={togglePath}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
