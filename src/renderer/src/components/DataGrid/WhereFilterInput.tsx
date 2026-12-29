import { useEffect, useMemo, useRef, useState } from 'react'
import { Filter, KeyRound, X } from 'lucide-react'
import type { ColumnMeta, DbDialect } from '@shared/types'
import { quoteIfNeeded } from '../../utils/sqlCompletion'

export type WhereSuggestionKind = 'column' | 'operator' | 'keyword' | 'value'

export interface WhereSuggestion {
  label: string
  insertText: string
  kind: WhereSuggestionKind
  detail?: string
  isPrimaryKey?: boolean
  replaceFrom: number
  replaceTo: number
  cursorOffset?: number
}

function formatSqlValue(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string') {
    if (value.length > 48) return null
    return `'${value.replace(/'/g, "''")}'`
  }
  return null
}

function unquoteIdent(raw: string): string {
  const t = raw.trim()
  if (t.length >= 2) {
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith('`') && t.endsWith('`'))) {
      return t.slice(1, -1)
    }
  }
  return t
}

function matchesPrefix(candidate: string, prefix: string): boolean {
  if (!prefix) return true
  return candidate.toLowerCase().includes(prefix.toLowerCase())
}

function rankMatch(candidate: string, prefix: string): number {
  if (!prefix) return 0
  const lowC = candidate.toLowerCase()
  const lowP = prefix.toLowerCase()
  if (lowC === lowP) return 0
  if (lowC.startsWith(lowP)) return 1
  return 2
}

const IDENT_END_RE = /(?:"(?:""|[^"])*"|`(?:``|[^`])*`|[a-zA-Z_$][a-zA-Z0-9_$]*)$/
const COMPARISON_OP_BEFORE_RE =
  /((?:"(?:""|[^"])*"|`(?:``|[^`])*`|[a-zA-Z_$][a-zA-Z0-9_$]*))\s*(=|!=|<>|<=|>=|<|>|\bLIKE\b|\bILIKE\b)\s*$/i
const VALUE_END_RE = /(?:'(?:''|[^'])*'|\b\d+(?:\.\d+)?\b|\bTRUE\b|\bFALSE\b|\bNULL\b|\))$/i

export function getWhereSuggestions(
  value: string,
  cursorPos: number,
  columns: ColumnMeta[],
  rows: Record<string, unknown>[],
  dialect: DbDialect
): WhereSuggestion[] {
  const clamped = Math.max(0, Math.min(cursorPos, value.length))
  const before = value.slice(0, clamped)
  const wordMatch = /([a-zA-Z_$][a-zA-Z0-9_$']*)$/.exec(before)
  const prefix = wordMatch ? wordMatch[1] : ''
  const replaceFrom = clamped - prefix.length
  const replaceTo = clamped
  const prevText = before.slice(0, replaceFrom)
  const prevTrimmed = prevText.trimEnd()

  if (dialect === 'mongodb') {
    return columns
      .filter((col) => matchesPrefix(col.name, prefix))
      .sort((a, b) => rankMatch(a.name, prefix) - rankMatch(b.name, prefix))
      .slice(0, 10)
      .map((col) => ({
        label: col.name,
        insertText: `"${col.name}"`,
        kind: 'column',
        detail: col.dataType,
        isPrimaryKey: col.isPrimaryKey,
        replaceFrom,
        replaceTo
      }))
  }

  const colByLower = new Map<string, ColumnMeta>()
  for (const col of columns) {
    colByLower.set(col.name.toLowerCase(), col)
  }

  // 1. After a comparison operator (e.g. `email = `) -> suggest sample values + NULL/TRUE/FALSE
  const opMatch = COMPARISON_OP_BEFORE_RE.exec(prevTrimmed)
  if (opMatch) {
    const colName = unquoteIdent(opMatch[1])
    const matchedCol = colByLower.get(colName.toLowerCase())
    const suggestions: WhereSuggestion[] = []
    const seen = new Set<string>()
    const needsSpace = prevText.length > 0 && !/\s$/.test(prevText) ? ' ' : ''

    if (matchedCol && rows.length > 0) {
      for (const row of rows) {
        const formatted = formatSqlValue(row[matchedCol.name])
        if (!formatted || seen.has(formatted)) continue
        seen.add(formatted)
        const rawLabel = String(row[matchedCol.name])
        if (matchesPrefix(rawLabel, prefix) || matchesPrefix(formatted, prefix)) {
          suggestions.push({
            label: formatted,
            insertText: `${needsSpace}${formatted} `,
            kind: 'value',
            detail: matchedCol.name,
            replaceFrom,
            replaceTo
          })
        }
        if (suggestions.length >= 6) break
      }
    }

    for (const kw of ['NULL', 'TRUE', 'FALSE']) {
      if (seen.has(kw)) continue
      if (matchesPrefix(kw, prefix)) {
        suggestions.push({
          label: kw,
          insertText: `${needsSpace}${kw} `,
          kind: 'keyword',
          detail: 'valor',
          replaceFrom,
          replaceTo
        })
      }
    }
    return suggestions.slice(0, 10)
  }

  // 2. Right after a column identifier (e.g. `name `) -> suggest comparison operators
  const identMatch = IDENT_END_RE.exec(prevTrimmed)
  const prevIdent = identMatch ? unquoteIdent(identMatch[0]) : null
  const isAfterColumn =
    prevIdent !== null &&
    colByLower.has(prevIdent.toLowerCase()) &&
    (/\s$/.test(prevText) || prefix.length > 0)

  if (isAfterColumn && !/\s+$/.test(prevTrimmed)) {
    const ops: { label: string; insert: string; detail: string; cursorOffset?: number }[] = [
      { label: '=', insert: '= ', detail: 'igual' },
      { label: '!=', insert: '!= ', detail: 'distinto' },
      { label: 'LIKE', insert: "LIKE '%%' ", detail: 'patrón', cursorOffset: -3 },
      ...(dialect === 'postgres'
        ? [{ label: 'ILIKE', insert: "ILIKE '%%' ", detail: 'patrón (sin mayús.)', cursorOffset: -3 }]
        : []),
      { label: 'IS NULL', insert: 'IS NULL ', detail: 'es nulo' },
      { label: 'IS NOT NULL', insert: 'IS NOT NULL ', detail: 'no es nulo' },
      { label: 'IN (...)', insert: 'IN () ', detail: 'en lista', cursorOffset: -2 },
      { label: '>', insert: '> ', detail: 'mayor que' },
      { label: '>=', insert: '>= ', detail: 'mayor o igual' },
      { label: '<', insert: '< ', detail: 'menor que' },
      { label: '<=', insert: '<= ', detail: 'menor o igual' },
      { label: 'BETWEEN', insert: 'BETWEEN  AND  ', detail: 'rango', cursorOffset: -6 }
    ]

    const needsSpace = prevText.length > 0 && !/\s$/.test(prevText) ? ' ' : ''
    const filteredOps = ops.filter((o) => matchesPrefix(o.label, prefix))
    if (filteredOps.length > 0) {
      return filteredOps.slice(0, 10).map((o) => ({
        label: o.label,
        insertText: `${needsSpace}${o.insert}`,
        kind: 'operator',
        detail: o.detail,
        replaceFrom,
        replaceTo,
        cursorOffset: o.cursorOffset
      }))
    }
  }

  // 3. After a complete literal/expression -> suggest AND / OR
  const isAfterValue =
    prevTrimmed.length > 0 &&
    VALUE_END_RE.test(prevTrimmed) &&
    !/\b(AND|OR|NOT)$/i.test(prevTrimmed) &&
    /\s$/.test(prevText)

  const suggestions: WhereSuggestion[] = []
  if (isAfterValue) {
    const logical = ['AND', 'OR']
    for (const kw of logical) {
      if (matchesPrefix(kw, prefix)) {
        suggestions.push({
          label: kw,
          insertText: `${kw} `,
          kind: 'keyword',
          detail: 'operador lógico',
          replaceFrom,
          replaceTo
        })
      }
    }
  }

  // 4. Default: suggest columns (+ NOT)
  const colSuggestions = columns
    .filter((col) => matchesPrefix(col.name, prefix))
    .sort((a, b) => rankMatch(a.name, prefix) - rankMatch(b.name, prefix))
    .map<WhereSuggestion>((col) => {
      const quoted = quoteIfNeeded(col.name, dialect)
      return {
        label: col.name,
        insertText: `${quoted} `,
        kind: 'column',
        detail: col.isPrimaryKey ? `${col.dataType} · PK` : col.dataType,
        isPrimaryKey: col.isPrimaryKey,
        replaceFrom,
        replaceTo
      }
    })

  suggestions.push(...colSuggestions)

  if (!isAfterValue && matchesPrefix('NOT', prefix)) {
    suggestions.push({
      label: 'NOT',
      insertText: 'NOT ',
      kind: 'keyword',
      detail: 'negación',
      replaceFrom,
      replaceTo
    })
  }

  return suggestions.slice(0, 10)
}

export interface WhereFilterInputProps {
  value: string
  columns: ColumnMeta[]
  rows: Record<string, unknown>[]
  dialect: DbDialect
  onChange: (value: string) => void
  onSubmit: (value: string) => void
}

const KIND_BADGE: Record<WhereSuggestionKind, { text: string; className: string }> = {
  column: { text: 'COL', className: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/25' },
  operator: { text: 'OP', className: 'bg-amber-500/15 text-amber-300 border-amber-400/25' },
  keyword: { text: 'KW', className: 'bg-violet-500/15 text-violet-300 border-violet-400/25' },
  value: { text: 'VAL', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25' }
}

export function WhereFilterInput({
  value,
  columns,
  rows,
  dialect,
  onChange,
  onSubmit
}: WhereFilterInputProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [cursorPos, setCursorPos] = useState(value.length)
  const [activeIndex, setActiveIndex] = useState(-1)

  const suggestions = useMemo(() => {
    if (!focused || dismissed || columns.length === 0) return []
    return getWhereSuggestions(value, cursorPos, columns, rows, dialect)
  }, [focused, dismissed, value, cursorPos, columns, rows, dialect])

  useEffect(() => {
    setActiveIndex(-1)
  }, [value, cursorPos, focused])

  const applySuggestion = (s: WhereSuggestion) => {
    const next = value.slice(0, s.replaceFrom) + s.insertText + value.slice(s.replaceTo)
    const nextCursor = s.replaceFrom + s.insertText.length + (s.cursorOffset ?? 0)
    onChange(next)
    setCursorPos(nextCursor)
    setDismissed(false)
    setActiveIndex(-1)
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus()
        inputRef.current.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  const placeholder =
    dialect === 'mongodb'
      ? 'Filtro JSON ej: {"activo": true}... (Enter)'
      : 'WHERE condicion... (Enter)'

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        setDismissed(true)
        onSubmit(value.trim())
      }}
      className="relative flex min-w-[180px] max-w-md flex-1 items-center"
    >
      <Filter className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-500" />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onFocus={(e) => {
          setFocused(true)
          setDismissed(false)
          setCursorPos(e.target.selectionStart ?? value.length)
        }}
        onBlur={() => {
          setFocused(false)
          setActiveIndex(-1)
        }}
        onChange={(e) => {
          onChange(e.target.value)
          setCursorPos(e.target.selectionStart ?? e.target.value.length)
          setDismissed(false)
        }}
        onClick={(e) => {
          setCursorPos(e.currentTarget.selectionStart ?? value.length)
        }}
        onKeyUp={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
            setCursorPos(e.currentTarget.selectionStart ?? value.length)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (suggestions.length > 0) {
              e.preventDefault()
              setDismissed(true)
              setActiveIndex(-1)
            }
            return
          }
          if (e.ctrlKey && e.key === ' ') {
            e.preventDefault()
            setDismissed(false)
            setCursorPos(e.currentTarget.selectionStart ?? value.length)
            return
          }
          if (suggestions.length === 0) return

          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActiveIndex((prev) => (prev + 1) % suggestions.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1))
          } else if (e.key === 'Tab') {
            e.preventDefault()
            const target = suggestions[activeIndex >= 0 ? activeIndex : 0]
            if (target) applySuggestion(target)
          } else if (e.key === 'Enter' && activeIndex >= 0) {
            e.preventDefault()
            const target = suggestions[activeIndex]
            if (target) applySuggestion(target)
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="h-7 w-full rounded-lg border border-slate-700/80 bg-slate-900/90 pl-7 pr-7 font-mono text-[11.5px] text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange('')
            setCursorPos(0)
            setDismissed(true)
            onSubmit('')
          }}
          className="absolute right-2 rounded p-0.5 text-slate-500 hover:text-slate-200"
          title="Limpiar filtro"
        >
          <X className="h-3 w-3" />
        </button>
      )}

      {suggestions.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-700/90 bg-slate-950/95 p-1 shadow-xl shadow-black/50 backdrop-blur-md"
        >
          {suggestions.map((s, idx) => {
            const badge = KIND_BADGE[s.kind]
            const isActive = idx === activeIndex
            return (
              <button
                key={`${s.kind}-${s.label}-${idx}`}
                type="button"
                onClick={() => applySuggestion(s)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11.5px] transition-colors ${
                  isActive
                    ? 'bg-indigo-600/30 text-white'
                    : 'text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                <span
                  className={`inline-flex w-8 shrink-0 items-center justify-center rounded border px-1 py-px font-mono text-[8.5px] font-semibold ${badge.className}`}
                >
                  {badge.text}
                </span>
                {s.isPrimaryKey && (
                  <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                )}
                <span className="min-w-0 flex-1 truncate font-mono">{s.label}</span>
                {s.detail && (
                  <span className="shrink-0 truncate font-mono text-[10px] text-slate-500">
                    {s.detail}
                  </span>
                )}
              </button>
            )
          })}
          <div className="mt-0.5 flex items-center justify-between border-t border-slate-800/80 px-2 pt-1 text-[9.5px] text-slate-500">
            <span>↑↓ navegar · Tab insertar</span>
            <span>Enter aplicar filtro</span>
          </div>
        </div>
      )}
    </form>
  )
}
