import React, { useEffect, useRef, useState } from 'react'
import { basicSetup } from 'codemirror'
import { startCompletion } from '@codemirror/autocomplete'
import { EditorView, keymap, placeholder as cmPlaceholder, tooltips } from '@codemirror/view'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { indentWithTab } from '@codemirror/commands'
import { MySQL, PostgreSQL, SQLite, keywordCompletionSource } from '@codemirror/lang-sql'
import { oneDark } from '@codemirror/theme-one-dark'
import {
  AlertCircle,
  Clock,
  Download,
  Eraser,
  Loader2,
  Play,
  Rows3,
  Sparkles,
  Terminal
} from 'lucide-react'
import type { DbDialect, QueryResult, SchemaItem } from '@shared/types'
import { createSqlCompletionSource } from '../../utils/sqlCompletion'

const lightEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#ffffff',
      color: '#0f172a'
    },
    '.cm-content': {
      caretColor: '#4f46e5'
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(79, 70, 229, 0.06)'
    },
    '.cm-gutters': {
      backgroundColor: '#f1f5f9',
      color: '#64748b',
      borderRight: '1px solid rgba(15, 23, 42, 0.1)'
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(79, 70, 229, 0.1)',
      color: '#4338ca'
    }
  },
  { dark: false }
)

export interface SqlEditorPaneProps {
  sql: string
  dialect: DbDialect
  schemas: SchemaItem[]
  result: QueryResult | null
  executing?: boolean
  error?: string | null
  isLightTheme?: boolean
  onChange: (sql: string) => void
  onExecute: (sqlToRun: string) => void
  renderResults?: (result: QueryResult) => React.ReactNode
}

function getCmDialect(dialect: DbDialect) {
  switch (dialect) {
    case 'postgres':
      return PostgreSQL
    case 'mysql':
      return MySQL
    case 'sqlite':
    case 'mongodb':
      return SQLite
  }
}

function formatBasicSql(input: string): string {
  const keywords = [
    'SELECT',
    'FROM',
    'WHERE',
    'GROUP BY',
    'ORDER BY',
    'HAVING',
    'LIMIT',
    'OFFSET',
    'LEFT JOIN',
    'RIGHT JOIN',
    'INNER JOIN',
    'FULL OUTER JOIN',
    'CROSS JOIN',
    'JOIN',
    'UNION ALL',
    'UNION',
    'SET',
    'VALUES',
    'RETURNING'
  ]
  let formatted = input.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim()
  for (const kw of keywords) {
    const regex = new RegExp(`\\s+(${kw})\\b`, 'gi')
    formatted = formatted.replace(regex, (_, m: string) => `\n${m.toUpperCase()}`)
  }
  formatted = formatted.replace(/^\s*(select|insert into|update|delete from)\b/i, (m) =>
    m.toUpperCase()
  )
  return formatted
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value)
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadBlob(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export const SqlEditorPane: React.FC<SqlEditorPaneProps> = ({
  sql,
  dialect,
  schemas,
  result,
  executing = false,
  error = null,
  isLightTheme = false,
  onChange,
  onExecute,
  renderResults
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const editorHostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const langCompartmentRef = useRef(new Compartment())
  const themeCompartmentRef = useRef(new Compartment())
  const onChangeRef = useRef(onChange)
  const onExecuteRef = useRef(onExecute)
  const isInternalChangeRef = useRef(false)

  const [editorHeightPct, setEditorHeightPct] = useState(42)
  const [draggingSplit, setDraggingSplit] = useState(false)

  onChangeRef.current = onChange
  onExecuteRef.current = onExecute

  const buildSqlExtensions = (currentSchemas: SchemaItem[], currentDialect: DbDialect) => {
    const cmDialect = getCmDialect(currentDialect)
    return [
      cmDialect.extension,
      cmDialect.language.data.of({
        autocomplete: createSqlCompletionSource(currentSchemas, currentDialect)
      }),
      cmDialect.language.data.of({
        autocomplete: keywordCompletionSource(cmDialect, true)
      })
    ]
  }

  // Initialize CodeMirror 6 once
  useEffect(() => {
    if (!editorHostRef.current) return

    const runCurrent = (view: EditorView): boolean => {
      const sel = view.state.selection.main
      const text = sel.empty
        ? view.state.doc.toString()
        : view.state.sliceDoc(sel.from, sel.to)
      if (text.trim()) {
        onExecuteRef.current(text.trim())
      }
      return true
    }

    const executeKeymap = Prec.highest(
      keymap.of([
        { key: 'Mod-Enter', run: runCurrent },
        { key: 'Ctrl-Enter', run: runCurrent }
      ])
    )

    const startState = EditorState.create({
      doc: sql,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        executeKeymap,
        themeCompartmentRef.current.of(isLightTheme ? lightEditorTheme : oneDark),
        cmPlaceholder('-- Escribe tu consulta SQL aquí... (Ctrl+Enter para ejecutar)'),
        tooltips({ parent: document.body }),
        langCompartmentRef.current.of(buildSqlExtensions(schemas, dialect)),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            isInternalChangeRef.current = true
            onChangeRef.current(update.state.doc.toString())

            const typedDot = update.transactions.some(
              (tr) => tr.isUserEvent('input.type')
            )
            if (typedDot) {
              const pos = update.state.selection.main.head
              if (pos > 0 && update.state.sliceDoc(pos - 1, pos) === '.') {
                queueMicrotask(() => {
                  if (viewRef.current === update.view) {
                    startCompletion(update.view)
                  }
                })
              }
            }
          }
        })
      ]
    })

    const view = new EditorView({
      state: startState,
      parent: editorHostRef.current
    })

    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Reconfigure SQL dialect and schema autocomplete dynamically
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: langCompartmentRef.current.reconfigure(buildSqlExtensions(schemas, dialect))
    })
  }, [dialect, schemas])

  // Switch CodeMirror theme dynamically
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(isLightTheme ? lightEditorTheme : oneDark)
    })
  }, [isLightTheme])

  // Sync external sql prop changes (e.g., tab switch / clear / format)
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (isInternalChangeRef.current) {
      isInternalChangeRef.current = false
      return
    }
    const currentDoc = view.state.doc.toString()
    if (currentDoc !== sql) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: sql }
      })
    }
  }, [sql])

  // Vertical split resize drag
  useEffect(() => {
    if (!draggingSplit) return
    const handleMove = (e: MouseEvent): void => {
      const container = containerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const pct = ((e.clientY - rect.top) / rect.height) * 100
      setEditorHeightPct(Math.min(78, Math.max(18, pct)))
    }
    const handleUp = (): void => setDraggingSplit(false)
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
    }
  }, [draggingSplit])

  const handleRunClick = (): void => {
    const view = viewRef.current
    if (view) {
      const sel = view.state.selection.main
      const selected = sel.empty ? '' : view.state.sliceDoc(sel.from, sel.to).trim()
      const toRun = selected || view.state.doc.toString().trim()
      if (toRun) onExecute(toRun)
    } else if (sql.trim()) {
      onExecute(sql.trim())
    }
  }

  const handleFormat = (): void => {
    const formatted = formatBasicSql(sql)
    onChange(formatted)
  }

  const handleClear = (): void => {
    onChange('')
    viewRef.current?.focus()
  }

  const handleExportCsv = (): void => {
    if (!result || result.columns.length === 0) return
    const headers = result.columns.map((c) => escapeCsvCell(c.name)).join(',')
    const lines = result.rows.map((row) =>
      result.columns.map((c) => escapeCsvCell(row[c.name])).join(',')
    )
    downloadBlob([headers, ...lines].join('\n'), 'kalyxdb-resultados.csv', 'text/csv;charset=utf-8;')
  }

  const handleExportJson = (): void => {
    if (!result) return
    downloadBlob(
      JSON.stringify(result.rows, null, 2),
      'kalyxdb-resultados.json',
      'application/json;charset=utf-8;'
    )
  }

  const hasRows = Boolean(result && result.rows.length > 0 && result.columns.length > 0)
  const displayError = error || result?.error || null

  return (
    <div
      ref={containerRef}
      className="flex h-full min-h-0 flex-col bg-obsidian-950 select-none"
    >
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-obsidian-900/90 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleRunClick}
            disabled={executing || !sql.trim()}
            className="flex h-7.5 items-center gap-1.5 rounded-md bg-indigo-500 px-3 text-xs font-semibold text-white shadow-[0_0_16px_-6px_rgba(99,102,241,0.85)] transition-colors hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {executing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3 w-3 fill-current" />
            )}
            Ejecutar
            <kbd className="ml-0.5 rounded bg-indigo-950/50 px-1 py-px font-mono text-[9.5px] font-normal text-indigo-100/85">
              Ctrl+Enter
            </kbd>
          </button>

          <button
            type="button"
            onClick={handleFormat}
            disabled={!sql.trim()}
            title="Formateo básico de palabras clave SQL"
            className="flex h-7.5 items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-400" />
            Formatear
          </button>

          <button
            type="button"
            onClick={handleClear}
            disabled={!sql}
            title="Limpiar editor"
            className="flex h-7.5 items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white disabled:opacity-40"
          >
            <Eraser className="h-3.5 w-3.5 text-zinc-400" />
            Limpiar
          </button>

          <span className="hidden pl-1 text-[11px] text-zinc-500 xl:inline">
            Tip: selecciona texto para ejecutar selección
          </span>
        </div>

        {/* Metrics & exports */}
        <div className="flex items-center gap-1.5">
          {result && !displayError && (
            <>
              <span className="inline-flex h-6.5 items-center gap-1 rounded-md border border-white/[0.07] bg-white/[0.03] px-2 font-mono text-[11px] text-zinc-300 tabular-nums">
                <Clock className="h-3 w-3 text-zinc-500" />
                {result.durationMs} ms
              </span>
              <span className="inline-flex h-6.5 items-center gap-1 rounded-md border border-white/[0.07] bg-white/[0.03] px-2 font-mono text-[11px] text-zinc-300 tabular-nums">
                <Rows3 className="h-3 w-3 text-indigo-400" />
                {result.columns.length > 0
                  ? `${result.rows.length.toLocaleString('es-ES')} filas`
                  : `${result.affectedRows ?? 0} afectadas`}
              </span>
            </>
          )}

          {hasRows && (
            <>
              <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />
              <button
                type="button"
                onClick={handleExportCsv}
                title="Exportar resultados a CSV"
                className="flex h-6.5 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <Download className="h-3 w-3 text-emerald-400" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                title="Exportar resultados a JSON"
                className="flex h-6.5 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <Download className="h-3 w-3 text-amber-400" />
                JSON
              </button>
            </>
          )}
        </div>
      </div>

      {/* Editor pane */}
      <div
        style={{ height: `${editorHeightPct}%` }}
        className="relative min-h-[110px] shrink-0 overflow-hidden select-text"
      >
        <div ref={editorHostRef} className="h-full w-full" />
      </div>

      {/* Resize handle */}
      <div
        role="separator"
        aria-orientation="horizontal"
        onMouseDown={() => setDraggingSplit(true)}
        className={`group flex h-2 shrink-0 cursor-row-resize items-center justify-center border-y border-white/[0.07] bg-obsidian-900 transition-colors hover:bg-indigo-500/20 ${
          draggingSplit ? 'bg-indigo-500/30' : ''
        }`}
      >
        <span className="h-[2px] w-10 rounded-full bg-white/[0.14] transition-colors group-hover:bg-indigo-400" />
      </div>

      {/* Results pane */}
      <div className="min-h-0 flex-1 overflow-hidden bg-obsidian-950 select-text">
        {executing ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Ejecutando consulta...
          </div>
        ) : displayError ? (
          <div className="p-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs text-rose-200 animate-fade-in">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="min-w-0">
                <p className="font-semibold text-rose-300">Error en la consulta SQL</p>
                <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[11.5px] text-rose-100/90">
                  {displayError}
                </pre>
              </div>
            </div>
          </div>
        ) : !result ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-zinc-600">
            <Terminal className="h-7 w-7 text-zinc-700" />
            <p>Ejecuta una consulta con Ctrl+Enter para ver los resultados aquí.</p>
          </div>
        ) : result.columns.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-zinc-300">
            <div className="rounded-full border border-emerald-400/25 bg-emerald-500/12 px-3 py-1 font-medium text-emerald-300">
              Consulta ejecutada correctamente
            </div>
            <p className="text-[11.5px] text-zinc-500 tabular-nums">
              {result.affectedRows ?? 0} filas afectadas · {result.durationMs} ms
            </p>
          </div>
        ) : renderResults ? (
          <div className="h-full w-full overflow-hidden">{renderResults(result)}</div>
        ) : (
          /* Clean built-in fallback results table */
          <div className="h-full w-full overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-obsidian-900">
                <tr className="border-b border-white/[0.08] text-[11px] font-semibold text-zinc-300">
                  <th className="w-10 border-r border-white/[0.05] px-2.5 py-2 text-center font-mono text-zinc-600">
                    #
                  </th>
                  {result.columns.map((col) => (
                    <th
                      key={col.name}
                      className="whitespace-nowrap border-r border-white/[0.05] px-3 py-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono">{col.name}</span>
                        <span className="font-mono text-[9.5px] font-normal text-zinc-500">
                          {col.dataType}
                        </span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {result.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={result.columns.length + 1}
                      className="px-4 py-8 text-center text-xs text-zinc-500"
                    >
                      La consulta no devolvió filas.
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row, rowIdx) => (
                    <tr
                      key={rowIdx}
                      className="transition-colors hover:bg-white/[0.03]"
                    >
                      <td className="border-r border-white/[0.04] px-2.5 py-1.5 text-center font-mono text-[10.5px] text-zinc-600 tabular-nums">
                        {rowIdx + 1}
                      </td>
                      {result.columns.map((col) => {
                        const val = row[col.name]
                        return (
                          <td
                            key={col.name}
                            className="max-w-[320px] truncate border-r border-white/[0.04] px-3 py-1.5 font-mono text-[11.5px] text-zinc-200"
                          >
                            {val === null || val === undefined ? (
                              <span className="italic text-zinc-600">NULL</span>
                            ) : typeof val === 'object' ? (
                              JSON.stringify(val)
                            ) : (
                              String(val)
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
