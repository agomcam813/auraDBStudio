import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FilePlus2,
  Pencil,
  Plus,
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
  collectionName?: string
  editable?: boolean
  nativeObjects?: boolean
  onAddDocument?: () => void
  onStageDocumentChange?: (
    rowKey: string,
    updatedFields: Record<string, unknown>,
    isDraft: boolean
  ) => void
  onToggleDeleteRow?: (rowKey: string) => void
}

type FieldType = 'string' | 'number' | 'boolean' | 'null' | 'map' | 'array'

function getFieldType(val: unknown): FieldType {
  if (val === null || val === undefined) return 'null'
  if (Array.isArray(val)) return 'array'
  if (typeof val === 'object') return 'map'
  if (typeof val === 'boolean') return 'boolean'
  if (typeof val === 'number') return 'number'
  return 'string'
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

function cloneJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

function setNestedValue(
  root: unknown,
  path: Array<string | number>,
  nextValue: unknown
): unknown {
  if (path.length === 0) return nextValue
  const [head, ...rest] = path
  if (Array.isArray(root)) {
    const copy = [...root]
    const idx = Number(head)
    copy[idx] = setNestedValue(copy[idx], rest, nextValue)
    return copy
  }
  const obj =
    root !== null && typeof root === 'object' ? { ...(root as Record<string, unknown>) } : {}
  const key = String(head)
  obj[key] = setNestedValue(obj[key], rest, nextValue)
  return obj
}

function parseFieldInput(raw: string, type: FieldType): { ok: true; value: unknown } | { ok: false; error: string } {
  if (type === 'null') return { ok: true, value: null }
  if (type === 'string') return { ok: true, value: raw }
  if (type === 'boolean') {
    const low = raw.trim().toLowerCase()
    if (low === 'true' || low === '1' || low === 'si' || low === 'sí') {
      return { ok: true, value: true }
    }
    if (low === 'false' || low === '0' || low === 'no') {
      return { ok: true, value: false }
    }
    return { ok: false, error: 'Usa true o false para valores booleanos.' }
  }
  if (type === 'number') {
    const trimmed = raw.trim()
    if (!trimmed || !Number.isFinite(Number(trimmed))) {
      return { ok: false, error: 'Introduce un número válido.' }
    }
    return { ok: true, value: Number(trimmed) }
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (type === 'array' && !Array.isArray(parsed)) {
      return { ok: false, error: 'El valor debe ser un array JSON [ ... ].' }
    }
    if (type === 'map' && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) {
      return { ok: false, error: 'El valor debe ser un mapa JSON { ... }.' }
    }
    return { ok: true, value: parsed }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'JSON inválido.' }
  }
}

function getDocumentIdLabel(doc: Record<string, unknown>, primaryKeys: string[], index: number): string {
  if (primaryKeys.length > 0) {
    const joined = primaryKeys
      .map((pk) => {
        const val = doc[pk]
        if (val === null || val === undefined || val === '') return null
        return String(val)
      })
      .filter((part): part is string => part !== null)
      .join(' · ')
    if (joined) return joined
  }
  if (doc._id !== undefined && doc._id !== null && doc._id !== '') return String(doc._id)
  if (doc.id !== undefined && doc.id !== null && doc.id !== '') return String(doc.id)
  return `doc_${index + 1}`
}

const TYPE_BADGE_STYLE: Record<FieldType, string> = {
  string: 'text-emerald-300/80',
  number: 'text-sky-300/80',
  boolean: 'text-amber-300/85',
  null: 'text-slate-500',
  map: 'text-indigo-300/85',
  array: 'text-violet-300/85'
}

interface FirestoreFieldRowProps {
  fieldKey: string | number
  isArrayItem?: boolean
  value: unknown
  path: Array<string | number>
  depth: number
  pathKey: string
  modified?: boolean
  editable?: boolean
  collapsedPaths: Set<string>
  editingPathKey: string | null
  editDraft: string
  editType: FieldType
  editError: string | null
  onTogglePath: (pathKey: string) => void
  onStartEdit: (pathKey: string, value: unknown) => void
  onDraftChange: (draft: string) => void
  onTypeChange: (type: FieldType) => void
  onCommitEdit: (path: Array<string | number>) => void
  onCancelEdit: () => void
}

const FirestoreFieldRow: React.FC<FirestoreFieldRowProps> = ({
  fieldKey,
  isArrayItem = false,
  value,
  path,
  depth,
  pathKey,
  modified = false,
  editable = false,
  collapsedPaths,
  editingPathKey,
  editDraft,
  editType,
  editError,
  onTogglePath,
  onStartEdit,
  onDraftChange,
  onTypeChange,
  onCommitEdit,
  onCancelEdit
}) => {
  const fieldType = getFieldType(value)
  const isContainer = fieldType === 'map' || fieldType === 'array'
  const isCollapsed = collapsedPaths.has(pathKey)
  const isEditing = editingPathKey === pathKey

  const colorInfo =
    !isContainer && typeof value === 'string'
      ? detectCellColor(value, String(fieldKey))
      : null

  const entries = isContainer
    ? fieldType === 'array'
      ? (value as unknown[]).map((item, idx) => ({ key: idx as string | number, val: item, isArr: true }))
      : Object.entries(value as Record<string, unknown>).map(([k, v]) => ({
          key: k as string | number,
          val: v,
          isArr: false
        }))
    : []

  const indentPx = depth * 18 + 12

  if (isEditing) {
    return (
      <div
        className="border-b border-slate-800/50 bg-indigo-500/10 py-2 pr-3"
        style={{ paddingLeft: `${indentPx}px` }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11.5px] font-semibold text-indigo-300">
            {isArrayItem ? `[${String(fieldKey)}]` : String(fieldKey)}
          </span>
          <select
            value={editType}
            onChange={(e) => {
              const nextType = e.target.value as FieldType
              onTypeChange(nextType)
              if (nextType === 'boolean' && editDraft !== 'true' && editDraft !== 'false') {
                onDraftChange('true')
              } else if (nextType === 'null') {
                onDraftChange('')
              }
            }}
            className="h-7 rounded-md border border-slate-700 bg-obsidian-950 px-2 font-mono text-[11px] text-slate-200 focus:border-indigo-500 focus:outline-none"
          >
            <option value="string">string</option>
            <option value="number">number</option>
            <option value="boolean">boolean</option>
            <option value="null">null</option>
            <option value="map">map</option>
            <option value="array">array</option>
          </select>

          {editType === 'boolean' ? (
            <select
              value={editDraft === 'false' ? 'false' : 'true'}
              onChange={(e) => onDraftChange(e.target.value)}
              className="h-7 min-w-[110px] rounded-md border border-indigo-500/60 bg-obsidian-950 px-2 font-mono text-[11.5px] text-slate-100 focus:outline-none"
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : editType === 'null' ? (
            <span className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] italic text-slate-400">
              null
            </span>
          ) : (
            <input
              type="text"
              value={editDraft}
              autoFocus
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onCommitEdit(path)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  onCancelEdit()
                }
              }}
              className="h-7 min-w-[180px] flex-1 rounded-md border border-indigo-500/70 bg-obsidian-950 px-2.5 font-mono text-[11.5px] text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500/50"
            />
          )}

          <button
            type="button"
            onClick={() => onCommitEdit(path)}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
          >
            <Check className="h-3 w-3" />
            Guardar
          </button>
          <button
            type="button"
            onClick={onCancelEdit}
            className="inline-flex h-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900 px-2 text-slate-300 hover:bg-slate-800"
            title="Cancelar"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        {editError && (
          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-rose-300">
            <AlertCircle className="h-3 w-3 shrink-0" />
            {editError}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className={modified ? 'bg-amber-500/10' : ''}>
      <div
        className={`group flex min-h-[34px] items-center justify-between gap-2 border-b border-slate-800/45 pr-3 transition-colors ${
          modified ? 'ring-1 ring-inset ring-amber-500/30' : 'hover:bg-white/[0.03]'
        }`}
        style={{ paddingLeft: `${indentPx}px` }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 py-1">
          {isContainer ? (
            <button
              type="button"
              onClick={() => onTogglePath(pathKey)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"
              aria-label={isCollapsed ? 'Expandir campo' : 'Contraer campo'}
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="inline-block h-5 w-5 shrink-0" />
          )}

          <span
            className={`shrink-0 font-mono text-[12px] font-medium ${
              isArrayItem ? 'text-slate-500' : 'text-slate-200'
            }`}
          >
            {isArrayItem ? String(fieldKey) : String(fieldKey)}
          </span>

          <span className="shrink-0 font-mono text-[11px] text-slate-500">:</span>

          {isContainer ? (
            <button
              type="button"
              onClick={() => onTogglePath(pathKey)}
              className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] text-slate-400 hover:text-slate-200"
            >
              <span>
                {fieldType === 'array'
                  ? `[${entries.length} ${entries.length === 1 ? 'elemento' : 'elementos'}]`
                  : `{${entries.length} ${entries.length === 1 ? 'campo' : 'campos'}}`}
              </span>
            </button>
          ) : fieldType === 'null' ? (
            <span className="rounded bg-slate-800/80 px-1.5 py-px font-mono text-[11px] italic text-slate-400">
              null
            </span>
          ) : fieldType === 'boolean' ? (
            <span
              className={`rounded-full border px-2 py-px font-mono text-[10.5px] font-semibold ${
                value
                  ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/12 text-rose-300'
              }`}
            >
              {String(value)}
            </span>
          ) : fieldType === 'number' ? (
            <span className="font-mono text-[12px] text-sky-300 tabular-nums">
              {String(value)}
            </span>
          ) : colorInfo ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5">
              <span
                className="bg-checkerboard relative inline-flex h-3.5 w-3.5 shrink-0 overflow-hidden rounded-[3px] border border-white/25"
                title={colorInfo.cssColor}
              >
                <span
                  className="absolute inset-0"
                  style={{ backgroundColor: colorInfo.cssColor }}
                />
              </span>
              <span className="truncate font-mono text-[11.5px] text-slate-200">
                "{String(value)}"
              </span>
            </span>
          ) : (
            <span
              title={String(value)}
              className="min-w-0 truncate font-mono text-[12px] text-emerald-300"
            >
              "{String(value)}"
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className={`font-mono text-[10px] ${TYPE_BADGE_STYLE[fieldType]}`}>
            ({fieldType})
          </span>
          {editable && (
            <button
              type="button"
              onClick={() => onStartEdit(pathKey, value)}
              title={`Editar ${String(fieldKey)}`}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 opacity-0 transition-opacity hover:bg-white/[0.08] hover:text-indigo-300 group-hover:opacity-100"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {isContainer && !isCollapsed && entries.length > 0 && (
        <div className="border-l border-slate-800/70" style={{ marginLeft: `${indentPx + 9}px` }}>
          {entries.map((entry) => (
            <FirestoreFieldRow
              key={`${pathKey}.${String(entry.key)}`}
              fieldKey={entry.key}
              isArrayItem={entry.isArr}
              value={entry.val}
              path={[...path, entry.key]}
              depth={depth + 1}
              pathKey={`${pathKey}.${String(entry.key)}`}
              editable={editable}
              collapsedPaths={collapsedPaths}
              editingPathKey={editingPathKey}
              editDraft={editDraft}
              editType={editType}
              editError={editError}
              onTogglePath={onTogglePath}
              onStartEdit={onStartEdit}
              onDraftChange={onDraftChange}
              onTypeChange={onTypeChange}
              onCommitEdit={onCommitEdit}
              onCancelEdit={onCancelEdit}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export const NoSqlDocumentView: React.FC<NoSqlDocumentViewProps> = ({
  rows,
  primaryKeys,
  collectionName = 'colección',
  editable = false,
  nativeObjects = false,
  onAddDocument,
  onStageDocumentChange,
  onToggleDeleteRow
}) => {
  const [search, setSearch] = useState('')
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(rows[0]?.rowKey ?? null)
  const [inspectorMode, setInspectorMode] = useState<'firestore' | 'json'>('firestore')
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set())
  const [copiedId, setCopiedId] = useState(false)
  const [copiedJson, setCopiedJson] = useState(false)

  // Inline field editor
  const [editingPathKey, setEditingPathKey] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [editType, setEditType] = useState<FieldType>('string')
  const [editError, setEditError] = useState<string | null>(null)

  // Add field form
  const [addingField, setAddingField] = useState(false)
  const [newFieldName, setNewFieldName] = useState('')
  const [newFieldType, setNewFieldType] = useState<FieldType>('string')
  const [newFieldValue, setNewFieldValue] = useState('')
  const [newFieldError, setNewFieldError] = useState<string | null>(null)

  // Raw JSON editor
  const [rawJsonDraft, setRawJsonDraft] = useState('')
  const [rawJsonError, setRawJsonError] = useState<string | null>(null)

  const preparedRows = useMemo(() => {
    return rows.map((row, idx) => {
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
      const idLabel = getDocumentIdLabel(expandedDoc, primaryKeys, idx)
      return { ...row, expandedDoc, jsonStringCols, idLabel }
    })
  }, [rows, nativeObjects, primaryKeys])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return preparedRows
    return preparedRows.filter(
      (r) =>
        r.idLabel.toLowerCase().includes(q) ||
        JSON.stringify(r.expandedDoc).toLowerCase().includes(q)
    )
  }, [preparedRows, search])

  // Keep selected document valid when list changes
  useEffect(() => {
    if (filteredRows.length === 0) {
      setSelectedRowKey(null)
      return
    }
    if (!selectedRowKey || !filteredRows.some((r) => r.rowKey === selectedRowKey)) {
      setSelectedRowKey(filteredRows[0].rowKey)
    }
  }, [filteredRows, selectedRowKey])

  const activeRow = useMemo(
    () => filteredRows.find((r) => r.rowKey === selectedRowKey) ?? filteredRows[0] ?? null,
    [filteredRows, selectedRowKey]
  )

  useEffect(() => {
    setEditingPathKey(null)
    setEditError(null)
    setAddingField(false)
    setNewFieldError(null)
    setRawJsonError(null)
    if (activeRow) {
      setRawJsonDraft(JSON.stringify(activeRow.expandedDoc, null, 2))
    } else {
      setRawJsonDraft('')
    }
  }, [activeRow?.rowKey, inspectorMode])

  const togglePath = (pathKey: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(pathKey)) next.delete(pathKey)
      else next.add(pathKey)
      return next
    })
  }

  const collapseAll = () => {
    if (!activeRow) return
    const next = new Set<string>()
    for (const [k, v] of Object.entries(activeRow.expandedDoc)) {
      if (v !== null && typeof v === 'object') {
        next.add(`${activeRow.rowKey}.${k}`)
      }
    }
    setCollapsedPaths(next)
  }

  const expandAll = () => setCollapsedPaths(new Set())

  const stageTopLevelChange = (
    row: (typeof preparedRows)[number],
    topKey: string,
    newExpandedVal: unknown
  ) => {
    const finalVal =
      !nativeObjects && row.jsonStringCols.has(topKey) && newExpandedVal !== null && typeof newExpandedVal === 'object'
        ? JSON.stringify(newExpandedVal)
        : newExpandedVal
    onStageDocumentChange?.(row.rowKey, { [topKey]: finalVal }, Boolean(row.isDraft))
  }

  const handleStartEdit = (pathKey: string, value: unknown) => {
    const t = getFieldType(value)
    setEditType(t)
    setEditError(null)
    if (t === 'null') setEditDraft('')
    else if (t === 'map' || t === 'array') setEditDraft(JSON.stringify(value))
    else setEditDraft(String(value))
    setEditingPathKey(pathKey)
  }

  const handleCommitEdit = (path: Array<string | number>) => {
    if (!activeRow || path.length === 0) return
    const parsed = parseFieldInput(editDraft, editType)
    if (!parsed.ok) {
      setEditError(parsed.error)
      return
    }
    const topKey = String(path[0])
    if (path.length === 1) {
      stageTopLevelChange(activeRow, topKey, parsed.value)
    } else {
      const nextNested = setNestedValue(
        cloneJson(activeRow.expandedDoc[topKey]),
        path.slice(1),
        parsed.value
      )
      stageTopLevelChange(activeRow, topKey, nextNested)
    }
    setEditingPathKey(null)
    setEditError(null)
  }

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeRow) return
    const fieldName = newFieldName.trim()
    if (!fieldName) {
      setNewFieldError('El nombre del campo es obligatorio.')
      return
    }
    const parsed = parseFieldInput(newFieldValue, newFieldType)
    if (!parsed.ok) {
      setNewFieldError(parsed.error)
      return
    }
    stageTopLevelChange(activeRow, fieldName, parsed.value)
    setNewFieldName('')
    setNewFieldValue('')
    setNewFieldType('string')
    setNewFieldError(null)
    setAddingField(false)
  }

  const handleApplyRawJson = () => {
    if (!activeRow) return
    try {
      const parsed = JSON.parse(rawJsonDraft) as unknown
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setRawJsonError('El documento raíz debe ser un objeto JSON { ... }.')
        return
      }
      const nextObj = parsed as Record<string, unknown>
      const changed: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(nextObj)) {
        const finalVal =
          !nativeObjects && activeRow.jsonStringCols.has(k) && v !== null && typeof v === 'object'
            ? JSON.stringify(v)
            : v
        if (JSON.stringify(activeRow.doc[k]) !== JSON.stringify(finalVal)) {
          changed[k] = finalVal
        }
      }
      if (Object.keys(changed).length > 0) {
        onStageDocumentChange?.(activeRow.rowKey, changed, Boolean(activeRow.isDraft))
      }
      setRawJsonError(null)
    } catch (err) {
      setRawJsonError(err instanceof Error ? err.message : 'JSON inválido.')
    }
  }

  const handleCopyText = (text: string, which: 'id' | 'json') => {
    void navigator.clipboard.writeText(text)
    if (which === 'id') {
      setCopiedId(true)
      window.setTimeout(() => setCopiedId(false), 1200)
    } else {
      setCopiedJson(true)
      window.setTimeout(() => setCopiedJson(false), 1200)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian-950">
      {/* Firebase-style Breadcrumb Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-obsidian-900/90 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11.5px]">
          <Braces className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="truncate text-slate-300">{collectionName}</span>
          {activeRow && (
            <>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span className="max-w-[260px] truncate rounded bg-indigo-500/15 px-1.5 py-0.5 font-semibold text-indigo-300">
                {activeRow.idLabel}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-700/80 bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setInspectorMode('firestore')}
              className={`h-6 rounded px-2 text-[10.5px] font-medium transition-colors ${
                inspectorMode === 'firestore'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Firestore
            </button>
            <button
              type="button"
              onClick={() => setInspectorMode('json')}
              className={`h-6 rounded px-2 text-[10.5px] font-medium transition-colors ${
                inspectorMode === 'json'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              JSON Raw
            </button>
          </div>

          {inspectorMode === 'firestore' && activeRow && (
            <>
              <button
                type="button"
                onClick={expandAll}
                title="Expandir todos los mapas y arrays"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
              >
                <ChevronsUpDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={collapseAll}
                title="Contraer todos los mapas y arrays"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 text-[10.5px] text-slate-300 hover:bg-slate-800"
              >
                <ChevronsDownUp className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Master-Detail 2-Column Firebase Firestore Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Column: Document IDs */}
        <aside className="flex w-[250px] shrink-0 flex-col border-r border-slate-800/80 bg-obsidian-900/60">
          <div className="shrink-0 space-y-2 border-b border-slate-800/70 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
                Documentos ({filteredRows.length})
              </span>
              {editable && onAddDocument && (
                <button
                  type="button"
                  onClick={onAddDocument}
                  className="inline-flex h-6 items-center gap-1 rounded-md bg-indigo-600 px-2 text-[10.5px] font-semibold text-white hover:bg-indigo-500"
                >
                  <FilePlus2 className="h-3 w-3" />
                  Nuevo
                </button>
              )}
            </div>
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar ID o campo..."
                className="h-7 w-full rounded-md border border-slate-700/80 bg-obsidian-950 pl-7 pr-6 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-1.5 text-slate-500 hover:text-slate-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {filteredRows.length === 0 ? (
              <div className="px-3 py-8 text-center text-[11px] text-slate-500">
                Sin documentos
              </div>
            ) : (
              filteredRows.map((row) => {
                const isSelected = activeRow?.rowKey === row.rowKey
                return (
                  <button
                    key={row.rowKey}
                    type="button"
                    onClick={() => setSelectedRowKey(row.rowKey)}
                    className={`flex w-full items-center justify-between gap-2 border-l-2 px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-500/15 text-indigo-200'
                        : 'border-transparent text-slate-300 hover:bg-white/[0.04]'
                    } ${row.isDeleted ? 'opacity-55 line-through' : ''}`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="truncate font-mono text-[11.5px]">{row.idLabel}</span>
                      {row.isDraft && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-px font-mono text-[8.5px] font-bold text-emerald-300">
                          NEW
                        </span>
                      )}
                      {row.isDeleted && (
                        <span className="shrink-0 rounded bg-rose-500/20 px-1 py-px font-mono text-[8.5px] font-bold text-rose-300">
                          DEL
                        </span>
                      )}
                      {!row.isDeleted && row.modifiedCols && row.modifiedCols.size > 0 && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                      )}
                    </div>
                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isSelected ? 'text-indigo-400' : 'text-slate-600'
                      }`}
                    />
                  </button>
                )
              })
            )}
          </div>
        </aside>

        {/* Right Column: Selected Document Fields Inspector */}
        <section className="flex min-w-0 flex-1 flex-col bg-obsidian-950">
          {!activeRow ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Braces className="h-8 w-8 text-slate-600" />
              <p>Selecciona un documento para inspeccionar sus campos.</p>
            </div>
          ) : (
            <>
              {/* Document Header */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-obsidian-900/40 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                    ID
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyText(activeRow.idLabel, 'id')}
                    title="Copiar ID del documento"
                    className="inline-flex max-w-[320px] items-center gap-1.5 truncate rounded-md border border-slate-700/80 bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-slate-100 hover:bg-slate-800"
                  >
                    <span className="truncate">{activeRow.idLabel}</span>
                    {copiedId ? (
                      <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0 text-slate-500" />
                    )}
                  </button>
                  <span className="font-mono text-[10.5px] text-slate-500">
                    {Object.keys(activeRow.expandedDoc).length} campos
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {editable && !activeRow.isDeleted && inspectorMode === 'firestore' && nativeObjects && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingField((prev) => !prev)
                        setNewFieldError(null)
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Añadir campo
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(JSON.stringify(activeRow.expandedDoc, null, 2), 'json')
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2.5 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    {copiedJson ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copiar JSON
                  </button>

                  {editable && onToggleDeleteRow && (
                    <button
                      type="button"
                      onClick={() => onToggleDeleteRow(activeRow.rowKey)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
                        activeRow.isDeleted
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                          : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300'
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                      {activeRow.isDeleted ? 'Restaurar' : 'Eliminar'}
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Add Field Drawer (for schema-less NoSQL docs) */}
              {addingField && !activeRow.isDeleted && (
                <form
                  onSubmit={handleAddField}
                  className="shrink-0 space-y-2 border-b border-emerald-500/30 bg-emerald-500/5 px-4 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newFieldName}
                      onChange={(e) => setNewFieldName(e.target.value)}
                      placeholder="nombre_campo"
                      autoFocus
                      className="h-7 w-40 rounded-md border border-slate-700 bg-obsidian-950 px-2.5 font-mono text-[11.5px] text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <select
                      value={newFieldType}
                      onChange={(e) => {
                        const t = e.target.value as FieldType
                        setNewFieldType(t)
                        if (t === 'boolean') setNewFieldValue('true')
                        else if (t === 'map') setNewFieldValue('{}')
                        else if (t === 'array') setNewFieldValue('[]')
                        else setNewFieldValue('')
                      }}
                      className="h-7 rounded-md border border-slate-700 bg-obsidian-950 px-2 font-mono text-[11px] text-slate-200 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="string">string</option>
                      <option value="number">number</option>
                      <option value="boolean">boolean</option>
                      <option value="null">null</option>
                      <option value="map">map</option>
                      <option value="array">array</option>
                    </select>
                    {newFieldType === 'boolean' ? (
                      <select
                        value={newFieldValue === 'false' ? 'false' : 'true'}
                        onChange={(e) => setNewFieldValue(e.target.value)}
                        className="h-7 min-w-[100px] rounded-md border border-slate-700 bg-obsidian-950 px-2 font-mono text-[11.5px] text-slate-100"
                      >
                        <option value="true">true</option>
                        <option value="false">false</option>
                      </select>
                    ) : newFieldType !== 'null' ? (
                      <input
                        type="text"
                        value={newFieldValue}
                        onChange={(e) => setNewFieldValue(e.target.value)}
                        placeholder={
                          newFieldType === 'map'
                            ? '{ "clave": "valor" }'
                            : newFieldType === 'array'
                              ? '["a", "b"]'
                              : 'valor'
                        }
                        className="h-7 min-w-[180px] flex-1 rounded-md border border-slate-700 bg-obsidian-950 px-2.5 font-mono text-[11.5px] text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    ) : null}
                    <button
                      type="submit"
                      className="h-7 rounded-md bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      Añadir
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingField(false)}
                      className="h-7 rounded-md border border-slate-700 bg-slate-900 px-2 text-slate-300 hover:bg-slate-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {newFieldError && (
                    <p className="text-[11px] text-rose-300">{newFieldError}</p>
                  )}
                </form>
              )}

              {/* Inspector Body */}
              {inspectorMode === 'firestore' ? (
                <div className="min-h-0 flex-1 overflow-auto">
                  {Object.entries(activeRow.expandedDoc).length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Este documento no tiene campos.
                    </div>
                  ) : (
                    Object.entries(activeRow.expandedDoc).map(([key, value]) => (
                      <FirestoreFieldRow
                        key={`${activeRow.rowKey}.${key}`}
                        fieldKey={key}
                        value={value}
                        path={[key]}
                        depth={0}
                        pathKey={`${activeRow.rowKey}.${key}`}
                        modified={activeRow.modifiedCols?.has(key)}
                        editable={editable && !activeRow.isDeleted}
                        collapsedPaths={collapsedPaths}
                        editingPathKey={editingPathKey}
                        editDraft={editDraft}
                        editType={editType}
                        editError={editError}
                        onTogglePath={togglePath}
                        onStartEdit={handleStartEdit}
                        onDraftChange={setEditDraft}
                        onTypeChange={setEditType}
                        onCommitEdit={handleCommitEdit}
                        onCancelEdit={() => {
                          setEditingPathKey(null)
                          setEditError(null)
                        }}
                      />
                    ))
                  )}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
                  <textarea
                    value={rawJsonDraft}
                    readOnly={!editable || activeRow.isDeleted}
                    onChange={(e) => {
                      setRawJsonDraft(e.target.value)
                      setRawJsonError(null)
                    }}
                    className="min-h-0 flex-1 resize-none rounded-xl border border-slate-800 bg-obsidian-900 p-3 font-mono text-[12px] leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                    spellCheck={false}
                  />
                  {rawJsonError && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-300">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{rawJsonError}</span>
                    </div>
                  )}
                  {editable && !activeRow.isDeleted && (
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRawJsonDraft(JSON.stringify(activeRow.expandedDoc, null, 2))
                          setRawJsonError(null)
                        }}
                        className="h-7.5 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-300 hover:bg-slate-800"
                      >
                        Revertir
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyRawJson}
                        className="h-7.5 rounded-md bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        Aplicar JSON
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
