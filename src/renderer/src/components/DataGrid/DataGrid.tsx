import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Braces,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Database,
  Filter,
  KeyRound,
  Loader2,
  Palette,
  Plus,
  Table2,
  Trash2,
  X
} from 'lucide-react'
import type {
  ColumnMeta,
  CommitMutationsResult,
  DbDialect,
  QueryResult,
  TableMutation
} from '@shared/types'
import { detectCellColor, isColorColumnName } from '../../utils/colorUtils'
import { useAutoRefresh } from '../../hooks/useAutoRefresh'
import { AutoRefreshControl } from './AutoRefreshControl'
import { ColorCell } from './ColorCell'
import { StagedChangesBar } from './StagedChangesBar'
import { NoSqlDocumentView, type NoSqlDocumentRow } from './NoSqlDocumentView'

export interface DataGridProps {
  data: QueryResult | null
  loading?: boolean
  error?: string | null
  title?: string
  editable?: boolean
  dialect?: DbDialect
  schema?: string
  table?: string
  sortColumn?: string
  sortDir?: 'ASC' | 'DESC'
  whereClause?: string
  limit?: number
  offset?: number
  onSort?: (column: string, dir: 'ASC' | 'DESC') => void
  onWhereChange?: (whereClause: string) => void
  onPageChange?: (offset: number, limit: number) => void
  onRefresh?: () => void | Promise<void>
  onPreviewMutations?: (mutations: TableMutation[]) => Promise<string[]>
  onCommitMutations?: (mutations: TableMutation[]) => Promise<CommitMutationsResult>
  onDirtyChange?: (isDirty: boolean) => void
  onOpenStructure?: () => void
  compact?: boolean
  showAutoRefresh?: boolean
  autoRefreshDefaultEnabled?: boolean
}

interface DraftRow {
  __draftId: string
  values: Record<string, unknown>
}

interface EditingCellState {
  rowKey: string
  column: string
  isDraft: boolean
}

interface JsonPreviewState {
  column: string
  formatted: string
  top: number
  left: number
}

const PAGE_SIZES = [50, 100, 250, 500] as const

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    try {
      return JSON.stringify(a) === JSON.stringify(b)
    } catch {
      return false
    }
  }
  return false
}

function getRowPkValues(
  row: Record<string, unknown>,
  primaryKeys: string[]
): Record<string, unknown> {
  const pk: Record<string, unknown> = {}
  for (const key of primaryKeys) {
    pk[key] = row[key]
  }
  return pk
}

function getRowKey(
  row: Record<string, unknown>,
  primaryKeys: string[],
  fallbackIndex: number
): string {
  if (primaryKeys.length === 0) return `__row_${fallbackIndex}`
  return JSON.stringify(primaryKeys.map((k) => [k, row[k] ?? null]))
}

function tryParseJson(value: unknown): { isJson: boolean; formatted: string; summary: string } {
  if (value !== null && typeof value === 'object') {
    try {
      const formatted = JSON.stringify(value, null, 2)
      const summary = Array.isArray(value)
        ? `[${value.length}]`
        : `{${Object.keys(value as Record<string, unknown>).length}}`
      return { isJson: true, formatted, summary }
    } catch {
      return { isJson: false, formatted: '', summary: '' }
    }
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        const parsed = JSON.parse(trimmed) as unknown
        if (parsed !== null && typeof parsed === 'object') {
          const formatted = JSON.stringify(parsed, null, 2)
          const summary = Array.isArray(parsed)
            ? `[${parsed.length}]`
            : `{${Object.keys(parsed as Record<string, unknown>).length}}`
          return { isJson: true, formatted, summary }
        }
      } catch {
        return { isJson: false, formatted: '', summary: '' }
      }
    }
  }
  return { isJson: false, formatted: '', summary: '' }
}

function isBooleanColumn(col: ColumnMeta, sampleVal: unknown): boolean {
  return typeof sampleVal === 'boolean' || /\bbool(ean)?\b/i.test(col.dataType)
}

function isNumericColumn(col: ColumnMeta, sampleVal: unknown): boolean {
  return (
    typeof sampleVal === 'number' ||
    /\b(int|integer|bigint|smallint|tinyint|numeric|decimal|float|double|real|serial)\b/i.test(
      col.dataType
    )
  )
}

function quoteIdent(name: string, dialect: DbDialect): string {
  if (dialect === 'mysql') return `\`${name.replace(/`/g, '``')}\``
  return `"${name.replace(/"/g, '""')}"`
}

function formatSqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'object') {
    return `'${JSON.stringify(value).replace(/'/g, "''")}'`
  }
  return `'${String(value).replace(/'/g, "''")}'`
}

function buildFallbackSqlPreview(
  mutations: TableMutation[],
  dialect: DbDialect,
  schema?: string,
  table?: string
): string[] {
  const targetTable = table
    ? schema && dialect !== 'sqlite'
      ? `${quoteIdent(schema, dialect)}.${quoteIdent(table, dialect)}`
      : quoteIdent(table, dialect)
    : '<table>'

  return mutations.map((m) => {
    if (m.type === 'insert') {
      const cols = Object.keys(m.values)
      const colList = cols.map((c) => quoteIdent(c, dialect)).join(', ')
      const valList = cols.map((c) => formatSqlLiteral(m.values[c])).join(', ')
      return `INSERT INTO ${targetTable} (${colList}) VALUES (${valList});`
    }
    if (m.type === 'update') {
      const sets = Object.entries(m.changes)
        .map(([k, v]) => `${quoteIdent(k, dialect)} = ${formatSqlLiteral(v)}`)
        .join(', ')
      const where = Object.entries(m.primaryKeyValues)
        .map(([k, v]) => `${quoteIdent(k, dialect)} = ${formatSqlLiteral(v)}`)
        .join(' AND ')
      return `UPDATE ${targetTable} SET ${sets} WHERE ${where};`
    }
    const where = Object.entries(m.primaryKeyValues)
      .map(([k, v]) => `${quoteIdent(k, dialect)} = ${formatSqlLiteral(v)}`)
      .join(' AND ')
    return `DELETE FROM ${targetTable} WHERE ${where};`
  })
}

export function DataGrid({
  data,
  loading = false,
  error = null,
  title,
  editable = false,
  dialect = 'postgres',
  schema,
  table,
  sortColumn,
  sortDir = 'ASC',
  whereClause = '',
  limit = 100,
  offset = 0,
  onSort,
  onWhereChange,
  onPageChange,
  onRefresh,
  onPreviewMutations,
  onCommitMutations,
  onDirtyChange,
  onOpenStructure,
  compact = false,
  showAutoRefresh = true,
  autoRefreshDefaultEnabled = false
}: DataGridProps): React.JSX.Element {
  const columns = useMemo(() => data?.columns ?? [], [data?.columns])
  const rows = useMemo(() => data?.rows ?? [], [data?.rows])
  const primaryKeys = useMemo(() => data?.primaryKeys ?? [], [data?.primaryKeys])
  const canEdit = Boolean(editable && data?.editable !== false && columns.length > 0)
  const canMutateExisting = canEdit && primaryKeys.length > 0

  const [whereDraft, setWhereDraft] = useState(whereClause)
  const [viewMode, setViewMode] = useState<'table' | 'nosql'>(
    dialect === 'mongodb' ? 'nosql' : 'table'
  )
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(() => new Set())
  const [focusedCell, setFocusedCell] = useState<{ rowKey: string; column: string } | null>(null)
  const [editingCell, setEditingCell] = useState<EditingCellState | null>(null)
  const [editDraft, setEditDraft] = useState<string>('')
  const [editIsNull, setEditIsNull] = useState(false)

  // Staged mutations
  const [stagedUpdates, setStagedUpdates] = useState<Map<string, Record<string, unknown>>>(
    () => new Map()
  )
  const [insertedRows, setInsertedRows] = useState<DraftRow[]>([])
  const [deletedRowKeys, setDeletedRowKeys] = useState<Set<string>>(() => new Set())
  const [committing, setCommitting] = useState(false)
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)
  const [jsonPreview, setJsonPreview] = useState<JsonPreviewState | null>(null)

  const draftCounterRef = useRef(0)
  const inlineInputRef = useRef<HTMLInputElement | null>(null)
  const bannerTimerRef = useRef<number | null>(null)
  const prevDirtyRef = useRef(false)
  const tableContainerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setWhereDraft(whereClause)
  }, [whereClause])

  useEffect(() => {
    setViewMode(dialect === 'mongodb' ? 'nosql' : 'table')
  }, [dialect])

  const showBanner = useCallback((kind: 'success' | 'error', message: string) => {
    if (bannerTimerRef.current) {
      window.clearTimeout(bannerTimerRef.current)
      bannerTimerRef.current = null
    }
    setBanner({ kind, message })
    if (kind === 'success') {
      bannerTimerRef.current = window.setTimeout(() => {
        setBanner(null)
      }, 3200)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current)
    }
  }, [])

  // Reset transient selection/editing when table identity changes
  useEffect(() => {
    setStagedUpdates(new Map())
    setInsertedRows([])
    setDeletedRowKeys(new Set())
    setSelectedRowKeys(new Set())
    setEditingCell(null)
    setFocusedCell(null)
    setJsonPreview(null)
  }, [schema, table])

  // Close JSON preview on outside click or Escape
  useEffect(() => {
    if (!jsonPreview) return
    const handleDown = () => setJsonPreview(null)
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJsonPreview(null)
    }
    window.addEventListener('mousedown', handleDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [jsonPreview])

  const rowIndexByKey = useMemo(() => {
    const map = new Map<string, { row: Record<string, unknown>; index: number }>()
    rows.forEach((row, index) => {
      const key = getRowKey(row, primaryKeys, index)
      map.set(key, { row, index })
    })
    return map
  }, [rows, primaryKeys])

  const effectiveUpdatedCount = useMemo(() => {
    let count = 0
    for (const [rowKey, changes] of stagedUpdates.entries()) {
      if (deletedRowKeys.has(rowKey)) continue
      if (Object.keys(changes).length > 0) count += 1
    }
    return count
  }, [stagedUpdates, deletedRowKeys])

  const insertedCount = insertedRows.length
  const deletedCount = deletedRowKeys.size
  const totalStaged = effectiveUpdatedCount + insertedCount + deletedCount
  const isDirty = totalStaged > 0

  useEffect(() => {
    if (prevDirtyRef.current !== isDirty) {
      prevDirtyRef.current = isDirty
      onDirtyChange?.(isDirty)
    }
  }, [isDirty, onDirtyChange])

  const autoRefresh = useAutoRefresh({
    onRefresh: () => onRefresh?.(),
    defaultEnabled: autoRefreshDefaultEnabled,
    defaultIntervalMs: 5000,
    paused: isDirty || editingCell !== null || committing,
    isFetching: loading
  })

  // Detect color columns from column name or sampled cell values
  const colorColumns = useMemo(() => {
    const set = new Set<string>()
    const sampleRows = rows.slice(0, 100)
    for (const col of columns) {
      if (isColorColumnName(col.name)) {
        set.add(col.name)
        continue
      }
      for (const row of sampleRows) {
        if (detectCellColor(row[col.name], col.name) !== null) {
          set.add(col.name)
          break
        }
      }
    }
    return set
  }, [columns, rows])

  const buildMutations = useCallback((): TableMutation[] => {
    const mutations: TableMutation[] = []

    for (const draft of insertedRows) {
      const values: Record<string, unknown> = {}
      for (const col of columns) {
        const val = draft.values[col.name]
        if (
          col.isAutoIncrement &&
          (val === null || val === undefined || val === '')
        ) {
          continue
        }
        values[col.name] = val === undefined ? null : val
      }
      mutations.push({ type: 'insert', values })
    }

    for (const [rowKey, changes] of stagedUpdates.entries()) {
      if (deletedRowKeys.has(rowKey)) continue
      if (Object.keys(changes).length === 0) continue
      const entry = rowIndexByKey.get(rowKey)
      if (!entry) continue
      mutations.push({
        type: 'update',
        primaryKeyValues: getRowPkValues(entry.row, primaryKeys),
        changes
      })
    }

    for (const rowKey of deletedRowKeys) {
      const entry = rowIndexByKey.get(rowKey)
      if (!entry) continue
      mutations.push({
        type: 'delete',
        primaryKeyValues: getRowPkValues(entry.row, primaryKeys)
      })
    }

    return mutations
  }, [insertedRows, stagedUpdates, deletedRowKeys, columns, rowIndexByKey, primaryKeys])

  const handleStageCellValue = useCallback(
    (rowKey: string, column: string, nextValue: unknown, isDraft: boolean) => {
      if (isDraft) {
        setInsertedRows((prev) =>
          prev.map((d) =>
            d.__draftId === rowKey ? { ...d, values: { ...d.values, [column]: nextValue } } : d
          )
        )
        return
      }
      const entry = rowIndexByKey.get(rowKey)
      if (!entry) return
      const originalValue = entry.row[column]

      setStagedUpdates((prev) => {
        const next = new Map(prev)
        const existingChanges = { ...(next.get(rowKey) ?? {}) }
        if (valuesEqual(originalValue, nextValue)) {
          delete existingChanges[column]
        } else {
          existingChanges[column] = nextValue
        }
        if (Object.keys(existingChanges).length === 0) {
          next.delete(rowKey)
        } else {
          next.set(rowKey, existingChanges)
        }
        return next
      })
    },
    [rowIndexByKey]
  )

  const beginEdit = useCallback(
    (rowKey: string, column: string, currentValue: unknown, isDraft: boolean) => {
      if (!isDraft && !canMutateExisting) return
      if (isDraft && !canEdit) return
      if (!isDraft && deletedRowKeys.has(rowKey)) return

      setEditingCell({ rowKey, column, isDraft })
      if (currentValue === null || currentValue === undefined) {
        setEditIsNull(true)
        setEditDraft('')
      } else if (typeof currentValue === 'object') {
        setEditIsNull(false)
        setEditDraft(JSON.stringify(currentValue))
      } else {
        setEditIsNull(false)
        setEditDraft(String(currentValue))
      }
    },
    [canEdit, canMutateExisting, deletedRowKeys]
  )

  useEffect(() => {
    if (editingCell && inlineInputRef.current) {
      inlineInputRef.current.focus()
      inlineInputRef.current.select()
    }
  }, [editingCell])

  const commitInlineEdit = useCallback(() => {
    if (!editingCell) return
    const col = columns.find((c) => c.name === editingCell.column)
    const entry = editingCell.isDraft ? undefined : rowIndexByKey.get(editingCell.rowKey)
    const sampleVal = entry?.row[editingCell.column]

    let parsedValue: unknown = editDraft
    if (editIsNull) {
      parsedValue = null
    } else if (col && isBooleanColumn(col, sampleVal)) {
      const low = editDraft.trim().toLowerCase()
      if (low === 'true' || low === '1' || low === 't' || low === 'yes') parsedValue = true
      else if (low === 'false' || low === '0' || low === 'f' || low === 'no') parsedValue = false
    } else if (col && isNumericColumn(col, sampleVal)) {
      const trimmed = editDraft.trim()
      if (trimmed === '' && col.nullable) {
        parsedValue = null
      } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
        const num = Number(trimmed)
        if (Number.isFinite(num)) parsedValue = num
      }
    }

    handleStageCellValue(editingCell.rowKey, editingCell.column, parsedValue, editingCell.isDraft)
    setEditingCell(null)
  }, [editingCell, columns, rowIndexByKey, editDraft, editIsNull, handleStageCellValue])

  const cancelInlineEdit = useCallback(() => {
    setEditingCell(null)
  }, [])

  const handleAddRow = useCallback(() => {
    if (!canEdit) return
    draftCounterRef.current += 1
    const draftId = `__draft_${Date.now()}_${draftCounterRef.current}`
    const values: Record<string, unknown> = {}
    for (const col of columns) {
      if (col.isAutoIncrement) {
        values[col.name] = null
      } else if (col.defaultValue !== null && col.defaultValue !== undefined) {
        values[col.name] = null
      } else if (col.nullable) {
        values[col.name] = null
      } else {
        values[col.name] = ''
      }
    }
    setInsertedRows((prev) => [{ __draftId: draftId, values }, ...prev])
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = 0
    }
    const firstEditableCol = columns.find((c) => !c.isAutoIncrement) ?? columns[0]
    if (firstEditableCol) {
      setFocusedCell({ rowKey: draftId, column: firstEditableCol.name })
      setEditingCell({ rowKey: draftId, column: firstEditableCol.name, isDraft: true })
      setEditDraft('')
      setEditIsNull(false)
    }
  }, [canEdit, columns])

  const handleDeleteSelected = useCallback(() => {
    if (!canEdit || selectedRowKeys.size === 0) return

    const draftIdsToRemove = new Set<string>()
    const existingToToggle: string[] = []

    for (const key of selectedRowKeys) {
      if (key.startsWith('__draft_')) {
        draftIdsToRemove.add(key)
      } else if (canMutateExisting) {
        existingToToggle.push(key)
      }
    }

    if (draftIdsToRemove.size > 0) {
      setInsertedRows((prev) => prev.filter((r) => !draftIdsToRemove.has(r.__draftId)))
    }

    if (existingToToggle.length > 0) {
      setDeletedRowKeys((prev) => {
        const next = new Set(prev)
        const allAlreadyDeleted = existingToToggle.every((k) => next.has(k))
        for (const k of existingToToggle) {
          if (allAlreadyDeleted) next.delete(k)
          else next.add(k)
        }
        return next
      })
    }

    setSelectedRowKeys(new Set())
  }, [canEdit, canMutateExisting, selectedRowKeys])

  const handleDiscard = useCallback(() => {
    setStagedUpdates(new Map())
    setInsertedRows([])
    setDeletedRowKeys(new Set())
    setEditingCell(null)
    setBanner(null)
  }, [])

  const handlePreviewSql = useCallback(async (): Promise<string[]> => {
    const mutations = buildMutations()
    if (onPreviewMutations) {
      return onPreviewMutations(mutations)
    }
    return buildFallbackSqlPreview(mutations, dialect, schema, table)
  }, [buildMutations, onPreviewMutations, dialect, schema, table])

  const handleCommit = useCallback(async () => {
    if (!isDirty || committing) return
    if (!onCommitMutations) {
      showBanner('error', 'No hay un manejador conectado para guardar cambios.')
      return
    }
    const mutations = buildMutations()
    if (mutations.length === 0) return

    setCommitting(true)
    setBanner(null)
    try {
      const result = await onCommitMutations(mutations)
      if (!result.ok) {
        showBanner('error', result.error ?? 'Error al aplicar los cambios.')
        return
      }
      setStagedUpdates(new Map())
      setInsertedRows([])
      setDeletedRowKeys(new Set())
      setEditingCell(null)
      setSelectedRowKeys(new Set())
      showBanner(
        'success',
        `${result.appliedCount} ${result.appliedCount === 1 ? 'cambio guardado' : 'cambios guardados'} en ${result.durationMs} ms`
      )
      if (onRefresh) {
        await onRefresh()
      }
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'Error inesperado al guardar cambios.')
    } finally {
      setCommitting(false)
    }
  }, [isDirty, committing, onCommitMutations, buildMutations, showBanner, onRefresh])

  // Global keyboard shortcuts: Ctrl+S to commit
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (isDirty) {
          e.preventDefault()
          void handleCommit()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isDirty, handleCommit])

  const handleHeaderSort = (colName: string) => {
    if (!onSort) return
    const nextDir: 'ASC' | 'DESC' =
      sortColumn === colName && sortDir === 'ASC' ? 'DESC' : 'ASC'
    onSort(colName, nextDir)
  }

  const toggleSelectRow = (rowKey: string) => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev)
      if (next.has(rowKey)) next.delete(rowKey)
      else next.add(rowKey)
      return next
    })
  }

  const allExistingKeys = useMemo(
    () => rows.map((row, idx) => getRowKey(row, primaryKeys, idx)),
    [rows, primaryKeys]
  )
  const allVisibleSelected =
    allExistingKeys.length > 0 && allExistingKeys.every((k) => selectedRowKeys.has(k))

  const toggleSelectAll = () => {
    setSelectedRowKeys((prev) => {
      if (allVisibleSelected) return new Set()
      const next = new Set(prev)
      for (const k of allExistingKeys) next.add(k)
      for (const d of insertedRows) next.add(d.__draftId)
      return next
    })
  }

  const renderCellContent = (
    rowKey: string,
    col: ColumnMeta,
    value: unknown,
    isDraft: boolean,
    isDeleted: boolean
  ) => {
    const isEditingThis =
      editingCell !== null && editingCell.rowKey === rowKey && editingCell.column === col.name

    if (isEditingThis) {
      return (
        <div
          className="flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <input
            ref={inlineInputRef}
            type="text"
            value={editIsNull ? '' : editDraft}
            disabled={editIsNull}
            onChange={(e) => {
              setEditIsNull(false)
              setEditDraft(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitInlineEdit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                cancelInlineEdit()
              }
            }}
            placeholder={editIsNull ? 'NULL' : ''}
            className="h-6 w-full min-w-[90px] rounded border border-indigo-500 bg-slate-950 px-1.5 font-mono text-[11.5px] text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500/60 disabled:opacity-50"
          />
          {col.nullable && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setEditIsNull((prev) => !prev)}
              title="Alternar NULL"
              className={`h-6 shrink-0 rounded border px-1 font-mono text-[9.5px] transition-colors ${
                editIsNull
                  ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              NULL
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={commitInlineEdit}
            title="Confirmar (Enter)"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-indigo-600 text-white hover:bg-indigo-500"
          >
            <Check className="h-3 w-3" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={cancelInlineEdit}
            title="Cancelar (Esc)"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-900 text-slate-400 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )
    }

    const detectedColor = detectCellColor(value, col.name)
    const isColColor = colorColumns.has(col.name)
    const isNullOrEmpty = value === null || value === undefined || value === ''

    if (detectedColor || (isColColor && isNullOrEmpty)) {
      return (
        <ColorCell
          value={value}
          columnName={col.name}
          detected={detectedColor}
          nullable={col.nullable}
          editable={(isDraft ? canEdit : canMutateExisting) && !isDeleted}
          isColorColumn={isColColor}
          onChange={(nextVal) => handleStageCellValue(rowKey, col.name, nextVal, isDraft)}
        />
      )
    }

    if (value === null || value === undefined) {
      return (
        <span className="inline-flex rounded bg-slate-800/80 px-1.5 py-px font-mono text-[10px] tracking-wide text-slate-500">
          NULL
        </span>
      )
    }

    if (typeof value === 'boolean') {
      return (
        <span
          className={`inline-flex items-center rounded-full border px-1.5 py-px font-mono text-[10px] font-medium ${
            value
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              : 'border-slate-700 bg-slate-800/70 text-slate-400'
          }`}
        >
          {value ? 'true' : 'false'}
        </span>
      )
    }

    const jsonInfo = tryParseJson(value)
    if (jsonInfo.isJson) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            const rect = e.currentTarget.getBoundingClientRect()
            const popW = 360
            const popH = 240
            const left = Math.min(rect.left, window.innerWidth - popW - 12)
            const top =
              rect.bottom + popH > window.innerHeight - 12
                ? Math.max(12, rect.top - popH - 6)
                : rect.bottom + 6
            setJsonPreview({ column: col.name, formatted: jsonInfo.formatted, top, left })
          }}
          className="inline-flex max-w-full items-center gap-1 rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10.5px] text-indigo-200 hover:bg-indigo-500/20"
          title="Ver JSON formateado"
        >
          <Braces className="h-3 w-3 shrink-0 text-indigo-400" />
          <span className="truncate">{jsonInfo.summary}</span>
        </button>
      )
    }

    return (
      <span
        className={`block truncate font-mono text-[12px] ${
          typeof value === 'number' ? 'text-sky-200/90 tabular-nums' : 'text-slate-200'
        }`}
        title={String(value)}
      >
        {String(value)}
      </span>
    )
  }

  const totalRows = data?.totalRows
  const rangeStart = rows.length > 0 ? offset + 1 : 0
  const rangeEnd = offset + rows.length
  const hasPrev = offset > 0
  const hasNext = totalRows !== undefined ? offset + limit < totalRows : rows.length === limit

  const nosqlRows = useMemo<NoSqlDocumentRow[]>(() => {
    const out: NoSqlDocumentRow[] = []
    for (const draft of insertedRows) {
      out.push({
        rowKey: draft.__draftId,
        doc: draft.values,
        isDraft: true,
        isDeleted: false
      })
    }
    rows.forEach((row, idx) => {
      const rowKey = getRowKey(row, primaryKeys, idx)
      const overrides = stagedUpdates.get(rowKey)
      const doc = overrides ? { ...row, ...overrides } : row
      out.push({
        rowKey,
        doc,
        isDraft: false,
        isDeleted: deletedRowKeys.has(rowKey),
        modifiedCols: overrides ? new Set(Object.keys(overrides)) : undefined
      })
    })
    return out
  }, [insertedRows, rows, primaryKeys, stagedUpdates, deletedRowKeys])

  const cellPadding = compact ? 'px-2.5 py-1' : 'px-3 py-1.5'

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian-950 text-slate-200">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-950/90 px-3 py-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {(title || table) && (
            <div className="flex items-center gap-1.5 pr-1">
              <Table2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span className="truncate text-xs font-semibold text-slate-100">
                {title ?? table}
              </span>
            </div>
          )}

          {onWhereChange && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                onWhereChange(whereDraft.trim())
              }}
              className="relative flex min-w-[180px] max-w-md flex-1 items-center"
            >
              <Filter className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-500" />
              <input
                type="text"
                value={whereDraft}
                onChange={(e) => setWhereDraft(e.target.value)}
                placeholder="WHERE condicion... (Enter)"
                className="h-7 w-full rounded-lg border border-slate-700/80 bg-slate-900/90 pl-7 pr-7 font-mono text-[11.5px] text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40"
              />
              {whereDraft && (
                <button
                  type="button"
                  onClick={() => {
                    setWhereDraft('')
                    onWhereChange('')
                  }}
                  className="absolute right-2 rounded p-0.5 text-slate-500 hover:text-slate-200"
                  title="Limpiar filtro"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </form>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Fila</span>
            </button>
          )}

          {canEdit && selectedRowKeys.size > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/12 px-2.5 text-[11px] font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Eliminar fila ({selectedRowKeys.size})</span>
            </button>
          )}

          {onOpenStructure && (
            <button
              type="button"
              onClick={onOpenStructure}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <Columns3 className="h-3.5 w-3.5 text-slate-400" />
              <span>Estructura</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {colorColumns.size > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10.5px] font-medium text-violet-300"
              title={`Columnas de color detectadas: ${Array.from(colorColumns).join(', ')}`}
            >
              <Palette className="h-3 w-3" />
              <span>
                {colorColumns.size} {colorColumns.size === 1 ? 'color' : 'colores'}
              </span>
            </span>
          )}

          {columns.length > 0 && (
            <span className="rounded-md border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-[10.5px] text-slate-400">
              {columns.length} cols
            </span>
          )}

          {data && (
            <span className="rounded-md border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-[10.5px] text-slate-400">
              {data.durationMs} ms
            </span>
          )}

          {showAutoRefresh && onRefresh && (
            <AutoRefreshControl
              enabled={autoRefresh.enabled}
              intervalMs={autoRefresh.intervalMs}
              remainingMs={autoRefresh.remainingMs}
              progressPercent={autoRefresh.progressPercent}
              lastRefreshedAt={autoRefresh.lastRefreshedAt}
              isPaused={autoRefresh.isPaused}
              isFetching={loading}
              onToggle={autoRefresh.toggle}
              onIntervalChange={autoRefresh.setIntervalMs}
              onRefreshNow={autoRefresh.triggerNow}
            />
          )}

          {columns.length > 0 && (
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                title="Vista tabla SQL"
                className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition-colors ${
                  viewMode === 'table'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Table2 className="h-3 w-3" />
                Tabla
              </button>
              <button
                type="button"
                onClick={() => setViewMode('nosql')}
                title="Vista documentos NoSQL (JSON)"
                className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[10.5px] font-medium transition-colors ${
                  viewMode === 'nosql'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Braces className="h-3 w-3" />
                NoSQL
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Status banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11.5px] ${
            banner.kind === 'error'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {banner.kind === 'error' ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="m-4 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div className="min-w-0">
            <p className="font-semibold text-rose-100">Error al ejecutar consulta</p>
            <p className="mt-1 break-words font-mono text-[11.5px] text-rose-200/90">{error}</p>
          </div>
        </div>
      )}

      {/* Table viewport */}
      {!error && (
        <div
          ref={tableContainerRef}
          className="relative flex-1 min-h-0 overflow-auto"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && focusedCell && !editingCell) {
              if (focusedCell.rowKey.startsWith('__draft_')) {
                const draft = insertedRows.find((d) => d.__draftId === focusedCell.rowKey)
                if (draft) {
                  e.preventDefault()
                  beginEdit(
                    focusedCell.rowKey,
                    focusedCell.column,
                    draft.values[focusedCell.column],
                    true
                  )
                }
              } else {
                const entry = rowIndexByKey.get(focusedCell.rowKey)
                if (entry) {
                  e.preventDefault()
                  const overrides = stagedUpdates.get(focusedCell.rowKey)
                  const val =
                    overrides && focusedCell.column in overrides
                      ? overrides[focusedCell.column]
                      : entry.row[focusedCell.column]
                  beginEdit(focusedCell.rowKey, focusedCell.column, val, false)
                }
              }
            }
          }}
          tabIndex={0}
        >
          {loading && !data ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              <span>Cargando datos...</span>
            </div>
          ) : columns.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
              <Database className="h-8 w-8 text-slate-700" />
              <p className="text-xs font-medium text-slate-400">Sin resultados para mostrar</p>
              {data?.affectedRows !== undefined && (
                <p className="font-mono text-[11px] text-slate-500">
                  Filas afectadas: {data.affectedRows}
                </p>
              )}
            </div>
          ) : viewMode === 'nosql' ? (
            <NoSqlDocumentView
              rows={nosqlRows}
              primaryKeys={primaryKeys}
              collectionName={title ?? table ?? 'colección'}
              editable={canMutateExisting || canEdit}
              nativeObjects={dialect === 'mongodb'}
              onAddDocument={canEdit ? handleAddRow : undefined}
              onStageDocumentChange={(rowKey, updatedFields, isDraft) => {
                for (const [colName, val] of Object.entries(updatedFields)) {
                  handleStageCellValue(rowKey, colName, val, isDraft)
                }
              }}
              onToggleDeleteRow={(rowKey) => {
                if (rowKey.startsWith('__draft_')) {
                  setInsertedRows((prev) => prev.filter((d) => d.__draftId !== rowKey))
                  return
                }
                setDeletedRowKeys((prev) => {
                  const next = new Set(prev)
                  if (next.has(rowKey)) next.delete(rowKey)
                  else next.add(rowKey)
                  return next
                })
              }}
            />
          ) : (
            <table className="w-full min-w-max border-collapse text-left">
              <thead className="sticky top-0 z-20 bg-slate-950/95 backdrop-blur-md">
                <tr className="border-b border-slate-800">
                  <th className="sticky left-0 z-30 w-12 border-r border-slate-800/80 bg-slate-950/95 px-2.5 py-2 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      {canEdit && (
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          className="h-3.5 w-3.5 cursor-pointer rounded border-slate-600 bg-slate-900 accent-indigo-500"
                          aria-label="Seleccionar todas las filas"
                        />
                      )}
                      {!canEdit && <span className="font-mono text-[10px] text-slate-600">#</span>}
                    </div>
                  </th>
                  {columns.map((col) => {
                    const isSorted = sortColumn === col.name
                    const isColColor = colorColumns.has(col.name)
                    return (
                      <th
                        key={col.name}
                        className={`group select-none border-r border-slate-800/70 px-3 py-2 align-middle ${
                          onSort ? 'cursor-pointer hover:bg-slate-900/90' : ''
                        }`}
                        onClick={() => onSort && handleHeaderSort(col.name)}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {col.isPrimaryKey && (
                              <KeyRound
                                className="h-3 w-3 shrink-0 text-amber-400"
                                aria-label="Clave primaria"
                              />
                            )}
                            {isColColor && (
                              <Palette
                                className="h-3 w-3 shrink-0 text-violet-400"
                                aria-label="Columna de color"
                              />
                            )}
                            <span className="truncate text-[11.5px] font-semibold text-slate-200 group-hover:text-white">
                              {col.name}
                            </span>
                            <span className="shrink-0 rounded bg-slate-900 border border-slate-800 px-1 py-px font-mono text-[9.5px] font-normal text-slate-500">
                              {col.dataType}
                            </span>
                          </div>
                          {onSort && (
                            <span className="shrink-0 text-slate-600 group-hover:text-slate-400">
                              {isSorted ? (
                                sortDir === 'ASC' ? (
                                  <ArrowUp className="h-3 w-3 text-indigo-400" />
                                ) : (
                                  <ArrowDown className="h-3 w-3 text-indigo-400" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                              )}
                            </span>
                          )}
                        </div>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {/* Inserted draft rows */}
                {insertedRows.map((draft) => {
                  const isSelected = selectedRowKeys.has(draft.__draftId)
                  return (
                    <tr
                      key={draft.__draftId}
                      className={`bg-emerald-500/10 transition-colors hover:bg-emerald-500/15 ${
                        isSelected ? 'ring-1 ring-inset ring-indigo-500/60' : ''
                      }`}
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-800/80 bg-obsidian-900 px-2.5 py-1 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(draft.__draftId)}
                            className="h-3.5 w-3.5 cursor-pointer rounded border-emerald-500/60 bg-slate-900 accent-indigo-500"
                          />
                          <span className="font-mono text-[9.5px] font-semibold text-emerald-400">
                            NEW
                          </span>
                        </div>
                      </td>
                      {columns.map((col) => {
                        const val = draft.values[col.name]
                        const isFocused =
                          focusedCell?.rowKey === draft.__draftId &&
                          focusedCell?.column === col.name
                        return (
                          <td
                            key={col.name}
                            onClick={() =>
                              setFocusedCell({ rowKey: draft.__draftId, column: col.name })
                            }
                            onDoubleClick={() => beginEdit(draft.__draftId, col.name, val, true)}
                            className={`max-w-[300px] border-r border-emerald-500/20 align-middle ${cellPadding} ${
                              isFocused ? 'ring-1 ring-inset ring-indigo-400/80' : ''
                            }`}
                          >
                            {renderCellContent(draft.__draftId, col, val, true, false)}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}

                {/* Existing rows */}
                {rows.map((row, rowIdx) => {
                  const rowKey = getRowKey(row, primaryKeys, rowIdx)
                  const isDeleted = deletedRowKeys.has(rowKey)
                  const isSelected = selectedRowKeys.has(rowKey)
                  const rowOverrides = stagedUpdates.get(rowKey)

                  return (
                    <tr
                      key={rowKey}
                      className={`transition-colors ${
                        isDeleted
                          ? 'bg-rose-500/12 text-rose-300/70 line-through decoration-rose-400/70'
                          : isSelected
                            ? 'bg-indigo-500/10 hover:bg-indigo-500/15'
                            : rowIdx % 2 === 1
                              ? 'bg-slate-900/25 hover:bg-slate-800/45'
                              : 'hover:bg-slate-800/45'
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 border-r border-slate-800/80 px-2.5 py-1 text-center ${
                          isDeleted ? 'bg-obsidian-900' : 'bg-obsidian-950'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          {canEdit && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(rowKey)}
                              className="h-3.5 w-3.5 cursor-pointer rounded border-slate-700 bg-slate-900 accent-indigo-500"
                            />
                          )}
                          <span className="font-mono text-[10px] text-slate-600">
                            {offset + rowIdx + 1}
                          </span>
                        </div>
                      </td>
                      {columns.map((col) => {
                        const isModified =
                          !isDeleted && rowOverrides !== undefined && col.name in rowOverrides
                        const val = isModified ? rowOverrides[col.name] : row[col.name]
                        const isFocused =
                          focusedCell?.rowKey === rowKey && focusedCell?.column === col.name

                        return (
                          <td
                            key={col.name}
                            onClick={() => setFocusedCell({ rowKey, column: col.name })}
                            onDoubleClick={() => beginEdit(rowKey, col.name, val, false)}
                            className={`max-w-[300px] border-r border-slate-800/50 align-middle ${cellPadding} ${
                              isModified ? 'bg-amber-500/15 ring-1 ring-inset ring-amber-500/35' : ''
                            } ${isFocused ? 'ring-1 ring-inset ring-indigo-400/80' : ''}`}
                          >
                            {renderCellContent(rowKey, col, val, false, isDeleted)}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}

          {loading && data && (
            <div className="pointer-events-none absolute right-3 top-12 inline-flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-slate-950/90 px-2.5 py-1 text-[10.5px] text-indigo-300 shadow-lg">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Actualizando...</span>
            </div>
          )}
        </div>
      )}

      {/* Staged changes sticky bar */}
      <StagedChangesBar
        updatedCount={effectiveUpdatedCount}
        insertedCount={insertedCount}
        deletedCount={deletedCount}
        committing={committing}
        dialect={dialect}
        onPreviewSql={handlePreviewSql}
        onDiscard={handleDiscard}
        onCommit={() => void handleCommit()}
      />

      {/* Pagination footer */}
      {onPageChange && data && columns.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 bg-slate-950/90 px-3 py-1.5 text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <span className="font-mono">
              {rangeStart}–{rangeEnd}
              {totalRows !== undefined ? ` de ${totalRows}` : ''}
            </span>
            <select
              value={limit}
              onChange={(e) => onPageChange(0, Number(e.target.value))}
              className="h-6 rounded border border-slate-700/80 bg-slate-900 px-1.5 font-mono text-[10.5px] text-slate-300 focus:border-indigo-500 focus:outline-none"
              aria-label="Filas por página"
            >
              {PAGE_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} / pág
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!hasPrev || loading}
              onClick={() => onPageChange(Math.max(0, offset - limit), limit)}
              className="inline-flex h-6 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-40"
            >
              <ChevronLeft className="h-3 w-3" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={!hasNext || loading}
              onClick={() => onPageChange(offset + limit, limit)}
              className="inline-flex h-6 items-center gap-1 rounded border border-slate-700/80 bg-slate-900 px-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-40"
            >
              <span>Siguiente</span>
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* JSON preview popover */}
      {jsonPreview && (
        <div
          style={{ top: jsonPreview.top, left: jsonPreview.left }}
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-[360px] max-w-[90vw] overflow-hidden rounded-xl border border-slate-700/90 bg-slate-950/95 shadow-2xl shadow-black/60 backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
            <div className="flex items-center gap-1.5">
              <Braces className="h-3.5 w-3.5 text-indigo-400" />
              <span className="font-mono text-[11px] font-medium text-slate-200">
                {jsonPreview.column}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setJsonPreview(null)}
              className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <pre className="max-h-60 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-indigo-100">
            {jsonPreview.formatted}
          </pre>
        </div>
      )}
    </div>
  )
}

export default DataGrid
