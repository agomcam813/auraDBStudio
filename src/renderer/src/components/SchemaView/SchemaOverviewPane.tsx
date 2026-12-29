import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  Database,
  Eye,
  GitFork,
  KeyRound,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  Maximize2,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2
} from 'lucide-react'
import type { ConstraintInfo, ConstraintType, SchemaDetails, TableItem } from '@shared/types'
import {
  analyzeTableColumns,
  detectJunctionTables,
  inferFkCardinality
} from '../../utils/erDiagramUtils'

export interface SchemaOverviewPaneProps {
  schema: string
  details: SchemaDetails | null
  loading?: boolean
  error?: string | null
  initialSubTab?: SubTab
  onRefresh: () => void
  onOpenTableData: (schema: string, table: string) => void
  onOpenTableStructure: (schema: string, table: string) => void
  onRunSqlInNewTab: (sql: string, title?: string) => void
}

type SubTab = 'er' | 'views' | 'constraints'

interface NodePos {
  x: number
  y: number
}

const NODE_WIDTH = 304
const NODE_HEADER_H = 40
const NODE_ROW_H = 26
const NODE_PADDING_BOTTOM = 8
const COLOR_COL_REGEX =
  /(color|colour|hex|rgb|hsl|tint|shade|accent|bg|background|foreground|fg|fill|stroke|palette|swatch|theme|status_color)/i

function computeAutoLayout(
  tables: TableItem[],
  constraints: ConstraintInfo[]
): Record<string, NodePos> {
  // Build parent -> child depth levels (roots on left, children / bridges to the right)
  const outgoing = new Map<string, Set<string>>()
  const incomingCount = new Map<string, number>()
  const names = new Set(tables.map((t) => t.name))

  for (const t of tables) {
    outgoing.set(t.name, new Set())
    incomingCount.set(t.name, 0)
  }
  for (const c of constraints) {
    if (c.type !== 'FOREIGN KEY' || !c.foreignTable) continue
    if (!names.has(c.table) || !names.has(c.foreignTable) || c.table === c.foreignTable) continue
    // c.table references c.foreignTable -> c.foreignTable is parent (earlier column)
    const set = outgoing.get(c.table)!
    if (!set.has(c.foreignTable)) {
      set.add(c.foreignTable)
      incomingCount.set(c.foreignTable, (incomingCount.get(c.foreignTable) ?? 0) + 1)
    }
  }

  const levelMap = new Map<string, number>()
  const visiting = new Set<string>()
  const calcLevel = (name: string): number => {
    if (levelMap.has(name)) return levelMap.get(name)!
    if (visiting.has(name)) return 0
    visiting.add(name)
    let maxParent = -1
    for (const parent of outgoing.get(name) ?? []) {
      maxParent = Math.max(maxParent, calcLevel(parent))
    }
    visiting.delete(name)
    const lvl = maxParent + 1
    levelMap.set(name, lvl)
    return lvl
  }

  for (const t of tables) {
    calcLevel(t.name)
  }

  const groups = new Map<number, TableItem[]>()
  for (const t of tables) {
    const lvl = t.type === 'view' ? 99 : (levelMap.get(t.name) ?? 0)
    let list = groups.get(lvl)
    if (!list) {
      list = []
      groups.set(lvl, list)
    }
    list.push(t)
  }

  const sortedLevels = Array.from(groups.keys()).sort((a, b) => a - b)
  const gapX = 112
  const gapY = 56
  const positions: Record<string, NodePos> = {}

  sortedLevels.forEach((lvl, colIdx) => {
    const list = (groups.get(lvl) ?? []).sort((a, b) => {
      const inDiff = (incomingCount.get(b.name) ?? 0) - (incomingCount.get(a.name) ?? 0)
      if (inDiff !== 0) return inDiff
      return a.name.localeCompare(b.name)
    })
    let curY = 48
    for (const tbl of list) {
      const colCount = Math.max(1, tbl.columns?.length ?? 0)
      const nodeH = NODE_HEADER_H + colCount * NODE_ROW_H + NODE_PADDING_BOTTOM
      positions[tbl.name] = {
        x: 48 + colIdx * (NODE_WIDTH + gapX),
        y: curY
      }
      curY += nodeH + gapY
    }
  })

  return positions
}

function cubicBezierPoint(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number
): number {
  const mt = 1 - t
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3
}

function renderCrowFootMarker(
  x: number,
  y: number,
  dir: 1 | -1,
  kind: 'many' | 'one' | 'zero-one',
  color: string,
  strokeWidth: number
): React.ReactNode {
  // dir = 1 means line extends to the RIGHT (+x) from anchor (x, y)
  // dir = -1 means line extends to the LEFT (-x) from anchor (x, y)
  if (kind === 'many') {
    const back = x + dir * 13
    return (
      <g>
        <line x1={x} y1={y - 6} x2={back} y2={y} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1={x} y1={y + 6} x2={back} y2={y} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <line x1={x} y1={y} x2={back} y2={y} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      </g>
    )
  }
  if (kind === 'zero-one') {
    const barX = x + dir * 7
    const circleX = x + dir * 14
    return (
      <g>
        <line
          x1={barX}
          y1={y - 6}
          x2={barX}
          y2={y + 6}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        <circle
          cx={circleX}
          cy={y}
          r={4}
          fill="var(--color-obsidian-900)"
          stroke={color}
          strokeWidth={strokeWidth}
        />
      </g>
    )
  }
  // 'one' -> double perpendicular bar ||
  const bar1 = x + dir * 6
  const bar2 = x + dir * 11
  return (
    <g>
      <line x1={bar1} y1={y - 6} x2={bar1} y2={y + 6} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <line x1={bar2} y1={y - 6} x2={bar2} y2={y + 6} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </g>
  )
}

const CONSTRAINT_BADGE_STYLE: Record<ConstraintType, string> = {
  'PRIMARY KEY': 'border-amber-400/25 bg-amber-500/12 text-amber-300',
  'FOREIGN KEY': 'border-indigo-400/25 bg-indigo-500/12 text-indigo-300',
  UNIQUE: 'border-cyan-400/25 bg-cyan-500/12 text-cyan-300',
  CHECK: 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
}

export const SchemaOverviewPane: React.FC<SchemaOverviewPaneProps> = ({
  schema,
  details,
  loading = false,
  error = null,
  initialSubTab = 'er',
  onRefresh,
  onOpenTableData,
  onOpenTableStructure,
  onRunSqlInNewTab
}) => {
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab)

  useEffect(() => {
    setSubTab(initialSubTab)
  }, [initialSubTab])
  const [search, setSearch] = useState('')
  const [constraintFilter, setConstraintFilter] = useState<'ALL' | ConstraintType>('ALL')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Interactive ER state
  const [positions, setPositions] = useState<Record<string, NodePos>>({})
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState<NodePos>({ x: 0, y: 0 })
  const [hoveredTable, setHoveredTable] = useState<string | null>(null)
  const [hoveredFk, setHoveredFk] = useState<string | null>(null)

  const dragRef = useRef<{
    kind: 'node' | 'pan'
    nodeName?: string
    startClientX: number
    startClientY: number
    startX: number
    startY: number
  } | null>(null)

  const tables = details?.tables ?? []
  const views = details?.views ?? []
  const constraints = details?.constraints ?? []

  const fkConstraints = useMemo(
    () => constraints.filter((c) => c.type === 'FOREIGN KEY' && c.foreignTable),
    [constraints]
  )

  const tableCount = useMemo(() => tables.filter((t) => t.type === 'table').length, [tables])

  const fkColumnsByTable = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const fk of fkConstraints) {
      let set = map.get(fk.table)
      if (!set) {
        set = new Set<string>()
        map.set(fk.table, set)
      }
      for (const col of fk.columns) set.add(col)
    }
    return map
  }, [fkConstraints])

  // Initialize / update auto-layout whenever schema tables change
  useEffect(() => {
    if (tables.length === 0) {
      setPositions({})
      return
    }
    setPositions((prev) => {
      const auto = computeAutoLayout(tables, constraints)
      const next: Record<string, NodePos> = {}
      let hasNew = false
      for (const t of tables) {
        if (prev[t.name]) {
          next[t.name] = prev[t.name]
        } else {
          next[t.name] = auto[t.name]
          hasNew = true
        }
      }
      return hasNew || Object.keys(prev).length !== tables.length ? next : prev
    })
  }, [tables, constraints])

  const handleAutoLayout = useCallback(() => {
    setPositions(computeAutoLayout(tables, constraints))
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [tables, constraints])

  // Drag handlers
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const dx = (e.clientX - drag.startClientX) / zoom
      const dy = (e.clientY - drag.startClientY) / zoom
      if (drag.kind === 'node' && drag.nodeName) {
        const name = drag.nodeName
        setPositions((prev) => ({
          ...prev,
          [name]: {
            x: Math.max(0, Math.round(drag.startX + dx)),
            y: Math.max(0, Math.round(drag.startY + dy))
          }
        }))
      } else if (drag.kind === 'pan') {
        setPan({
          x: drag.startX + (e.clientX - drag.startClientX),
          y: drag.startY + (e.clientY - drag.startClientY)
        })
      }
    }
    const onUp = () => {
      dragRef.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [zoom])

  const copyText = useCallback((key: string, text: string) => {
    void navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500)
  }, [])

  const q = search.trim().toLowerCase()

  const filteredViews = useMemo(
    () =>
      q
        ? views.filter(
            (v) =>
              v.name.toLowerCase().includes(q) ||
              (v.definition ?? '').toLowerCase().includes(q)
          )
        : views,
    [views, q]
  )

  const filteredConstraints = useMemo(() => {
    return constraints.filter((c) => {
      if (constraintFilter !== 'ALL' && c.type !== constraintFilter) return false
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        c.table.toLowerCase().includes(q) ||
        c.columns.some((col) => col.toLowerCase().includes(q)) ||
        (c.foreignTable ?? '').toLowerCase().includes(q)
      )
    })
  }, [constraints, constraintFilter, q])

  // Compute SVG canvas size and FK bezier paths
  const tableMap = useMemo(() => new Map(tables.map((t) => [t.name, t])), [tables])

  const junctionTables = useMemo(
    () => detectJunctionTables(tables, constraints),
    [tables, constraints]
  )

  const columnAnalysisByTable = useMemo(() => {
    const map = new Map<string, ReturnType<typeof analyzeTableColumns>>()
    for (const t of tables) {
      map.set(t.name, analyzeTableColumns(t, constraints))
    }
    return map
  }, [tables, constraints])

  const canvasBounds = useMemo(() => {
    let maxX = 1040
    let maxY = 620
    for (const t of tables) {
      const p = positions[t.name]
      if (!p) continue
      const h = NODE_HEADER_H + Math.max(1, t.columns?.length ?? 0) * NODE_ROW_H + 24
      maxX = Math.max(maxX, p.x + NODE_WIDTH + 140)
      maxY = Math.max(maxY, p.y + h + 140)
    }
    return { width: maxX, height: maxY }
  }, [tables, positions])

  const erEdges = useMemo(() => {
    const getColumnAnchorY = (tableName: string, colName?: string): number => {
      const pos = positions[tableName]
      if (!pos) return 0
      const tbl = tableMap.get(tableName)
      const cols = tbl?.columns ?? []
      if (!colName) return pos.y + NODE_HEADER_H / 2
      const idx = cols.findIndex((c) => c.name === colName)
      if (idx === -1) return pos.y + NODE_HEADER_H / 2
      return pos.y + NODE_HEADER_H + idx * NODE_ROW_H + NODE_ROW_H / 2
    }

    return fkConstraints
      .map((fk, idx) => {
        const srcPos = positions[fk.table]
        const dstTable = fk.foreignTable
        if (!srcPos || !dstTable) return null
        const dstPos = positions[dstTable]
        if (!dstPos) return null

        const srcCol = fk.columns[0]
        const dstCol = fk.foreignColumns?.[0]
        const y1 = getColumnAnchorY(fk.table, srcCol)
        const y2 = getColumnAnchorY(dstTable, dstCol)

        let x1: number
        let x2: number
        let cx1: number
        let cx2: number
        let srcDir: 1 | -1
        let dstDir: 1 | -1

        if (srcPos.x + NODE_WIDTH <= dstPos.x) {
          x1 = srcPos.x + NODE_WIDTH
          x2 = dstPos.x
          srcDir = 1
          dstDir = -1
          const dx = Math.max(58, (x2 - x1) * 0.5)
          cx1 = x1 + dx
          cx2 = x2 - dx
        } else if (dstPos.x + NODE_WIDTH <= srcPos.x) {
          x1 = srcPos.x
          x2 = dstPos.x + NODE_WIDTH
          srcDir = -1
          dstDir = 1
          const dx = Math.max(58, (x1 - x2) * 0.5)
          cx1 = x1 - dx
          cx2 = x2 + dx
        } else {
          // Vertically overlapping -> route on the right side
          x1 = srcPos.x + NODE_WIDTH
          x2 = dstPos.x + NODE_WIDTH
          srcDir = 1
          dstDir = 1
          const arch = Math.max(70, Math.abs(y2 - y1) * 0.25)
          cx1 = x1 + arch
          cx2 = x2 + arch
        }

        const isBridgeEdge = junctionTables.has(fk.table)
        const card = inferFkCardinality(fk, tableMap.get(fk.table), constraints)
        const badgeLabel = isBridgeEdge ? 'N:M' : card.label
        const midX = cubicBezierPoint(x1, cx1, cx2, x2, 0.5)
        const midY = cubicBezierPoint(y1, y1, y2, y2, 0.5)

        const key = `${fk.name}-${fk.table}-${idx}`
        const path = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`
        return {
          key,
          fk,
          path,
          x1,
          y1,
          x2,
          y2,
          srcDir,
          dstDir,
          midX,
          midY,
          badgeLabel,
          isBridgeEdge,
          cardinality: card
        }
      })
      .filter((e): e is NonNullable<typeof e> => e !== null)
  }, [fkConstraints, positions, tableMap, junctionTables, constraints])

  return (
    <div className="flex h-full min-h-0 flex-col bg-obsidian-950 animate-fade-in">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-obsidian-900/90 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-400/25 bg-indigo-500/12 text-indigo-300">
            <GitFork className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-zinc-100">
                Esquema <span className="font-mono text-indigo-300">{schema}</span>
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-zinc-500">
              <span className="inline-flex items-center gap-1">
                <Table2 className="h-3 w-3 text-zinc-400" />
                {tableCount} tablas
              </span>
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3 w-3 text-cyan-400" />
                {views.length} vistas
              </span>
              <span className="inline-flex items-center gap-1">
                <Link2 className="h-3 w-3 text-indigo-400" />
                {fkConstraints.length} relaciones FK
              </span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 text-emerald-400" />
                {constraints.length} restricciones
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {subTab !== 'er' && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar..."
                className="h-7.5 w-44 rounded-md border border-white/[0.08] bg-obsidian-950 pr-2.5 pl-8 text-xs text-zinc-200 placeholder-zinc-600 outline-none focus:border-indigo-400/50"
              />
            </div>
          )}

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
      </div>

      {/* Sub-tabs */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] bg-obsidian-900/60 px-4">
        <div className="flex items-center gap-1">
          {[
            { id: 'er' as const, label: 'Diagrama ER Dinámico', icon: GitFork, count: tables.length },
            { id: 'views' as const, label: 'Vistas', icon: Eye, count: views.length },
            {
              id: 'constraints' as const,
              label: 'Restricciones',
              icon: ShieldCheck,
              count: constraints.length
            }
          ].map((tab) => {
            const Icon = tab.icon
            const active = subTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`relative flex h-9 items-center gap-1.5 px-3 text-xs font-medium transition-colors ${
                  active ? 'text-indigo-200' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-indigo-400' : ''}`} />
                {tab.label}
                <span className="rounded bg-white/[0.05] px-1.5 py-px font-mono text-[10px] text-zinc-400 tabular-nums">
                  {tab.count}
                </span>
                {active && (
                  <span className="absolute inset-x-1 bottom-0 h-[2px] rounded-full bg-indigo-400" />
                )}
              </button>
            )
          })}
        </div>

        {subTab === 'er' && tables.length > 0 && (
          <div className="flex items-center gap-1 py-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
              title="Alejar"
              className="flex h-6.5 w-6.5 items-center justify-center rounded border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="w-11 text-center font-mono text-[10.5px] text-zinc-400 tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
              title="Acercar"
              className="flex h-6.5 w-6.5 items-center justify-center rounded border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]"
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={handleAutoLayout}
              title="Auto-ordenar diagrama"
              className="ml-1 flex h-6.5 items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 text-[11px] text-zinc-300 hover:bg-white/[0.08] hover:text-white"
            >
              <LayoutGrid className="h-3 w-3" />
              Auto-ordenar
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1)
                setPan({ x: 0, y: 0 })
              }}
              title="Centrar vista"
              className="flex h-6.5 w-6.5 items-center justify-center rounded border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {error ? (
          <div className="p-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <p className="font-semibold text-rose-300">Error cargando esquema {schema}</p>
                <p className="mt-0.5 text-rose-200/80">{error}</p>
              </div>
            </div>
          </div>
        ) : loading && !details ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Cargando diagrama, vistas y restricciones de {schema}...
          </div>
        ) : subTab === 'er' ? (
          tables.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-500">
              <Database className="h-7 w-7 text-zinc-700" />
              <p>Este esquema no tiene tablas ni vistas todavía.</p>
            </div>
          ) : (
            <div
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('[data-er-node]')) return
                dragRef.current = {
                  kind: 'pan',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  startX: pan.x,
                  startY: pan.y
                }
              }}
              className="relative h-full w-full cursor-grab overflow-auto active:cursor-grabbing"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
                backgroundSize: `${Math.round(24 * zoom)}px ${Math.round(24 * zoom)}px`
              }}
            >
              <div
                style={{
                  width: canvasBounds.width,
                  height: canvasBounds.height,
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: '0 0'
                }}
                className="relative"
              >
                {/* SVG Relation layer with Crow's Foot markers and cardinality pills */}
                <svg
                  width={canvasBounds.width}
                  height={canvasBounds.height}
                  className="pointer-events-none absolute inset-0"
                >
                  {erEdges.map((edge) => {
                    const isHighlighted =
                      hoveredFk === edge.key ||
                      hoveredTable === edge.fk.table ||
                      hoveredTable === edge.fk.foreignTable

                    const baseColor = edge.isBridgeEdge
                      ? '#e879f9'
                      : edge.cardinality.kind === '1:1'
                        ? '#34d399'
                        : '#818cf8'
                    const strokeColor = isHighlighted
                      ? baseColor
                      : edge.isBridgeEdge
                        ? 'rgba(232, 121, 249, 0.55)'
                        : edge.cardinality.kind === '1:1'
                          ? 'rgba(52, 211, 153, 0.55)'
                          : 'rgba(129, 140, 248, 0.52)'
                    const strokeW = isHighlighted ? 2.4 : 1.6
                    const pillW = 34
                    const pillH = 18

                    return (
                      <g key={edge.key}>
                        {/* Invisible wide hit path */}
                        <path
                          d={edge.path}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14}
                          className="pointer-events-auto cursor-pointer"
                          onMouseEnter={() => setHoveredFk(edge.key)}
                          onMouseLeave={() => setHoveredFk(null)}
                        >
                          <title>
                            {edge.fk.table}.{edge.fk.columns.join(',')} → {edge.fk.foreignTable}.
                            {(edge.fk.foreignColumns ?? []).join(',')} ·{' '}
                            {edge.isBridgeEdge
                              ? 'Tabla puente N:M'
                              : edge.cardinality.detailedLabel}{' '}
                            ({edge.fk.name})
                          </title>
                        </path>
                        <path
                          d={edge.path}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={strokeW}
                          className="transition-all duration-150"
                        />
                        {renderCrowFootMarker(
                          edge.x1,
                          edge.y1,
                          edge.srcDir,
                          edge.cardinality.sourceMany ? 'many' : 'one',
                          isHighlighted ? baseColor : strokeColor,
                          strokeW
                        )}
                        {renderCrowFootMarker(
                          edge.x2,
                          edge.y2,
                          edge.dstDir,
                          edge.cardinality.targetOptional ? 'zero-one' : 'one',
                          isHighlighted ? baseColor : strokeColor,
                          strokeW
                        )}
                        {/* Cardinality pill at curve midpoint */}
                        <g
                          transform={`translate(${edge.midX}, ${edge.midY})`}
                          className="pointer-events-auto cursor-pointer"
                          onMouseEnter={() => setHoveredFk(edge.key)}
                          onMouseLeave={() => setHoveredFk(null)}
                        >
                          <title>
                            {edge.fk.table}.{edge.fk.columns.join(',')} → {edge.fk.foreignTable}.
                            {(edge.fk.foreignColumns ?? []).join(',')} ·{' '}
                            {edge.isBridgeEdge
                              ? 'Tabla puente N:M'
                              : edge.cardinality.detailedLabel}
                          </title>
                          <rect
                            x={-pillW / 2}
                            y={-pillH / 2}
                            width={pillW}
                            height={pillH}
                            rx={9}
                            fill="var(--color-obsidian-900)"
                            stroke={isHighlighted ? baseColor : strokeColor}
                            strokeWidth={isHighlighted ? 1.5 : 1}
                          />
                          <text
                            x={0}
                            y={0.5}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={isHighlighted ? 'var(--color-slate-100)' : baseColor}
                            fontSize={10}
                            fontWeight={700}
                            fontFamily="var(--font-mono)"
                          >
                            {edge.badgeLabel}
                          </text>
                        </g>
                      </g>
                    )
                  })}
                </svg>

                {/* Draggable table/view cards */}
                {tables.map((tbl) => {
                  const pos = positions[tbl.name] ?? { x: 40, y: 40 }
                  const fkSet = fkColumnsByTable.get(tbl.name)
                  const colAnalysis = columnAnalysisByTable.get(tbl.name)
                  const bridgeInfo = junctionTables.get(tbl.name)
                  const isView = tbl.type === 'view'
                  const isHovered = hoveredTable === tbl.name
                  const cols = tbl.columns ?? []

                  return (
                    <div
                      key={tbl.name}
                      data-er-node="true"
                      onMouseEnter={() => setHoveredTable(tbl.name)}
                      onMouseLeave={() => setHoveredTable((cur) => (cur === tbl.name ? null : cur))}
                      style={{
                        left: pos.x,
                        top: pos.y,
                        width: NODE_WIDTH
                      }}
                      className={`absolute overflow-hidden rounded-xl border bg-obsidian-900/95 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur transition-shadow ${
                        isHovered
                          ? isView
                            ? 'border-cyan-400/50 shadow-[0_0_24px_-6px_rgba(34,211,238,0.45)]'
                            : bridgeInfo
                              ? 'border-fuchsia-400/55 shadow-[0_0_24px_-6px_rgba(232,121,249,0.45)]'
                              : 'border-indigo-400/55 shadow-[0_0_24px_-6px_rgba(99,102,241,0.5)]'
                          : bridgeInfo
                            ? 'border-fuchsia-400/30'
                            : 'border-white/[0.1]'
                      }`}
                    >
                      {/* Drag handle header */}
                      <div
                        onPointerDown={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return
                          e.stopPropagation()
                          dragRef.current = {
                            kind: 'node',
                            nodeName: tbl.name,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            startX: pos.x,
                            startY: pos.y
                          }
                        }}
                        className={`flex h-[40px] cursor-move items-center justify-between gap-2 border-b px-3 ${
                          isView
                            ? 'border-cyan-400/20 bg-cyan-500/10'
                            : bridgeInfo
                              ? 'border-fuchsia-400/20 bg-fuchsia-500/10'
                              : 'border-white/[0.08] bg-obsidian-800/90'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {isView ? (
                            <Eye className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                          ) : (
                            <Table2
                              className={`h-3.5 w-3.5 shrink-0 ${
                                bridgeInfo ? 'text-fuchsia-400' : 'text-indigo-400'
                              }`}
                            />
                          )}
                          <span className="truncate font-mono text-xs font-semibold text-zinc-100">
                            {tbl.name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {bridgeInfo && (
                            <span
                              title={`Tabla puente N:M (${bridgeInfo.relatedTables.join(' ↔ ')})`}
                              className="rounded border border-fuchsia-400/30 bg-fuchsia-500/20 px-1 py-px font-mono text-[9px] font-semibold text-fuchsia-200"
                            >
                              N:M
                            </span>
                          )}
                          {isView && (
                            <span className="rounded bg-cyan-500/20 px-1 py-px font-mono text-[9px] font-semibold text-cyan-300">
                              VISTA
                            </span>
                          )}
                          <button
                            type="button"
                            title="Ver datos"
                            onClick={() => onOpenTableData(schema, tbl.name)}
                            className="flex h-5.5 w-5.5 items-center justify-center rounded text-zinc-400 hover:bg-white/10 hover:text-indigo-200"
                          >
                            <Table2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Ver estructura"
                            onClick={() => onOpenTableStructure(schema, tbl.name)}
                            className="flex h-5.5 w-5.5 items-center justify-center rounded text-zinc-400 hover:bg-white/10 hover:text-cyan-200"
                          >
                            <Layers className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Columns */}
                      <div className="py-1">
                        {cols.length === 0 ? (
                          <div className="px-3 py-2 text-[11px] italic text-zinc-500">
                            Sin columnas visibles
                          </div>
                        ) : (
                          cols.map((col) => {
                            const info = colAnalysis?.get(col.name)
                            const isFk = info?.isFk ?? fkSet?.has(col.name) ?? false
                            const isPk = info?.isPk ?? Boolean(col.isPrimaryKey)
                            const isColor = COLOR_COL_REGEX.test(col.name)
                            const isNotNull = info ? !info.nullable : false
                            return (
                              <div
                                key={col.name}
                                className="flex h-[26px] items-center justify-between gap-2 px-3 text-[11px] hover:bg-white/[0.03]"
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {isPk ? (
                                    <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                                  ) : isFk ? (
                                    <Link2 className="h-3 w-3 shrink-0 text-indigo-400" />
                                  ) : isColor ? (
                                    <Palette className="h-3 w-3 shrink-0 text-pink-400" />
                                  ) : (
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-700" />
                                  )}
                                  <span
                                    title={
                                      info?.fkTargets.length
                                        ? `${col.name} → ${info.fkTargets.join(', ')}`
                                        : col.name
                                    }
                                    className={`truncate font-mono ${
                                      isPk
                                        ? 'font-semibold text-amber-200'
                                        : isFk
                                          ? 'text-indigo-200'
                                          : 'text-zinc-200'
                                    }`}
                                  >
                                    {col.name}
                                  </span>
                                  {info?.isUniqueSingle && !isPk && (
                                    <span
                                      title="Restricción UNIQUE (único en la tabla)"
                                      className="shrink-0 rounded border border-cyan-400/35 bg-cyan-500/15 px-1 py-px font-mono text-[8.5px] font-bold text-cyan-300"
                                    >
                                      UQ
                                    </span>
                                  )}
                                  {info && !info.isUniqueSingle && info.isPartialUniqueOnly && (
                                    <span
                                      title="Índice UNIQUE parcial (con condición WHERE)"
                                      className="shrink-0 rounded border border-dashed border-cyan-400/30 bg-cyan-500/10 px-1 py-px font-mono text-[8.5px] text-cyan-300/80"
                                    >
                                      UQ*
                                    </span>
                                  )}
                                  {info && info.compositeUniqueGroups.length > 0 && (
                                    <span
                                      title={`UNIQUE compuesto: (${info.compositeUniqueGroups.map((g) => g.join(', ')).join(') · (')})`}
                                      className="shrink-0 rounded border border-dashed border-cyan-400/35 bg-cyan-500/10 px-1 py-px font-mono text-[8.5px] font-semibold text-cyan-200"
                                    >
                                      UQ+
                                    </span>
                                  )}
                                  {isFk && (
                                    <span
                                      title={`FK → ${info?.fkTargets.join(', ') ?? ''}`}
                                      className="shrink-0 rounded border border-indigo-400/30 bg-indigo-500/15 px-1 py-px font-mono text-[8.5px] font-semibold text-indigo-300"
                                    >
                                      FK
                                    </span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <span
                                    title={col.dataType}
                                    className="max-w-[82px] truncate font-mono text-[10px] text-zinc-500"
                                  >
                                    {col.dataType}
                                  </span>
                                  <span
                                    title={
                                      isNotNull
                                        ? 'Obligatorio (NOT NULL)'
                                        : 'Opcional (admite NULL)'
                                    }
                                    className={`font-mono text-[10px] font-bold ${
                                      isNotNull ? 'text-rose-400/80' : 'text-zinc-600'
                                    }`}
                                  >
                                    {isNotNull ? '*' : '?'}
                                  </span>
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Floating ER Legend */}
              <div className="pointer-events-none sticky bottom-3 left-3 z-20 inline-flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.08] bg-obsidian-900/90 px-3 py-1.5 text-[10px] text-zinc-400 shadow-lg backdrop-blur">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <strong className="font-mono text-emerald-300">1:1</strong> Uno a uno
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-indigo-400" />
                  <strong className="font-mono text-indigo-300">N:1</strong> Muchos a uno
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-fuchsia-400" />
                  <strong className="font-mono text-fuchsia-300">N:M</strong> Puente
                </span>
                <span className="h-3 w-px bg-white/[0.1]" />
                <span className="inline-flex items-center gap-1">
                  <strong className="rounded border border-cyan-400/35 bg-cyan-500/15 px-1 font-mono text-[8.5px] text-cyan-300">UQ</strong>
                  Único
                </span>
                <span className="inline-flex items-center gap-1">
                  <strong className="rounded border border-dashed border-cyan-400/35 bg-cyan-500/10 px-1 font-mono text-[8.5px] text-cyan-200">UQ+</strong>
                  Único compuesto
                </span>
                <span className="inline-flex items-center gap-1">
                  <strong className="font-mono text-rose-400">*</strong> NOT NULL
                </span>
                <span className="inline-flex items-center gap-1">
                  <strong className="font-mono text-zinc-500">?</strong> NULL
                </span>
              </div>
            </div>
          )
        ) : subTab === 'views' ? (
          <div className="h-full overflow-auto p-4">
            {filteredViews.length === 0 ? (
              <div className="flex h-52 flex-col items-center justify-center gap-2 text-center text-xs text-zinc-500">
                <Eye className="h-7 w-7 text-zinc-700" />
                <p>
                  {q
                    ? 'No hay vistas que coincidan con el filtro.'
                    : `El esquema "${schema}" no contiene vistas.`}
                </p>
              </div>
            ) : (
              <div className="grid gap-3">
                {filteredViews.map((v) => {
                  const copyId = `view-${v.name}`
                  const defSql = v.definition?.trim() || `SELECT * FROM ${schema}.${v.name};`
                  return (
                    <div
                      key={v.name}
                      className="overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-900/75"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-white/[0.02] px-3.5 py-2">
                        <div className="flex items-center gap-2">
                          <Eye className="h-4 w-4 text-cyan-400" />
                          <span className="font-mono text-xs font-semibold text-zinc-100">
                            {v.schema}.{v.name}
                          </span>
                          <span className="rounded bg-white/[0.05] px-1.5 py-px font-mono text-[10px] text-zinc-400">
                            {v.columns.length} cols
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(copyId, defSql)}
                            className="flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[11px] text-zinc-300 hover:bg-white/[0.08]"
                          >
                            {copiedKey === copyId ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            Copiar SQL
                          </button>
                          <button
                            type="button"
                            onClick={() => onRunSqlInNewTab(defSql)}
                            className="flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[11px] text-zinc-300 hover:bg-white/[0.08]"
                          >
                            <Code2 className="h-3 w-3 text-violet-400" />
                            Abrir SQL
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenTableData(v.schema, v.name)}
                            className="flex h-7 items-center gap-1 rounded-md border border-cyan-400/25 bg-cyan-500/12 px-2 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/22"
                          >
                            <Table2 className="h-3 w-3" />
                            Ver datos
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2 p-3">
                        {v.columns.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {v.columns.map((c) => (
                              <span
                                key={c.name}
                                className="rounded-md border border-white/[0.07] bg-obsidian-950 px-2 py-0.5 font-mono text-[10.5px] text-zinc-300"
                              >
                                {c.name}{' '}
                                <span className="text-zinc-500">{c.dataType}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        <pre className="max-h-48 overflow-auto rounded-lg border border-white/[0.06] bg-obsidian-950 p-3 font-mono text-[11.5px] text-zinc-300">
                          {defSql}
                        </pre>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          /* Constraints tab */
          <div className="flex h-full min-h-0 flex-col p-4">
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {(
                ['ALL', 'PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE', 'CHECK'] as Array<
                  'ALL' | ConstraintType
                >
              ).map((type) => {
                const count =
                  type === 'ALL'
                    ? constraints.length
                    : constraints.filter((c) => c.type === type).length
                const active = constraintFilter === type
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setConstraintFilter(type)}
                    className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-200'
                        : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                    }`}
                  >
                    <span>{type === 'ALL' ? 'Todas' : type}</span>
                    <span className="font-mono text-[10px] opacity-75 tabular-nums">{count}</span>
                  </button>
                )
              })}
            </div>

            {filteredConstraints.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-zinc-500">
                <ShieldCheck className="h-7 w-7 text-zinc-700" />
                <p>No se encontraron restricciones para este filtro.</p>
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-white/[0.08] bg-obsidian-900/70">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-obsidian-900">
                    <tr className="border-b border-white/[0.07] text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase">
                      <th className="px-3.5 py-2.5">Tipo</th>
                      <th className="px-3.5 py-2.5">Nombre</th>
                      <th className="px-3.5 py-2.5">Tabla</th>
                      <th className="px-3.5 py-2.5">Columnas</th>
                      <th className="px-3.5 py-2.5">Referencia / Definición</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {filteredConstraints.map((c, idx) => (
                      <tr
                        key={`${c.table}-${c.name}-${idx}`}
                        className="transition-colors hover:bg-white/[0.03]"
                      >
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CONSTRAINT_BADGE_STYLE[c.type]}`}
                          >
                            {c.type}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11.5px] text-zinc-200">
                          {c.name}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenTableStructure(c.schema, c.table)}
                            className="font-mono text-[11.5px] text-indigo-300 hover:underline"
                          >
                            {c.table}
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-zinc-300">
                          {c.columns.length > 0 ? c.columns.join(', ') : '—'}
                        </td>
                        <td className="max-w-[380px] px-3.5 py-2.5 font-mono text-[11px] text-zinc-400">
                          {c.type === 'FOREIGN KEY' && c.foreignTable ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-indigo-300">
                                → {c.foreignSchema ? `${c.foreignSchema}.` : ''}
                                {c.foreignTable}
                                {c.foreignColumns?.length ? `(${c.foreignColumns.join(', ')})` : ''}
                              </span>
                              {c.deleteRule && (
                                <span className="rounded bg-white/[0.05] px-1.5 py-px text-[9.5px] text-zinc-400">
                                  ON DELETE {c.deleteRule}
                                </span>
                              )}
                              {c.updateRule && (
                                <span className="rounded bg-white/[0.05] px-1.5 py-px text-[9.5px] text-zinc-400">
                                  ON UPDATE {c.updateRule}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="break-words">{c.definition || '—'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
