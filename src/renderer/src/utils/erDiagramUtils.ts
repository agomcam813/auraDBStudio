import type { ConstraintInfo, TableItem } from '@shared/types'

export interface ColumnErAnalysis {
  name: string
  dataType: string
  isPk: boolean
  isFk: boolean
  fkTargets: string[]
  isUniqueSingle: boolean
  compositeUniqueGroups: string[][]
  isPartialUniqueOnly: boolean
  nullable: boolean
}

export interface FkCardinality {
  kind: '1:1' | 'N:1'
  label: '1:1' | 'N:1'
  detailedLabel: string
  sourceMany: boolean
  targetOptional: boolean
}

export interface JunctionTableInfo {
  tableName: string
  relatedTables: string[]
}

const AUDIT_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'deleted_at',
  'createdat',
  'updatedat',
  'deletedat',
  'timestamp'
])

/**
 * Analyzes each column of a table to determine PK, FK targets,
 * single-column UNIQUE, composite UNIQUE groups, and nullability.
 */
export function analyzeTableColumns(
  table: TableItem,
  constraints: ConstraintInfo[]
): Map<string, ColumnErAnalysis> {
  const tableConstraints = constraints.filter((c) => c.table === table.name)
  const pkConstraints = tableConstraints.filter((c) => c.type === 'PRIMARY KEY')
  const uniqueConstraints = tableConstraints.filter((c) => c.type === 'UNIQUE')
  const fkConstraints = tableConstraints.filter((c) => c.type === 'FOREIGN KEY')

  const pkCols = new Set<string>()
  for (const pk of pkConstraints) {
    for (const col of pk.columns) pkCols.add(col)
  }

  const map = new Map<string, ColumnErAnalysis>()
  for (const col of table.columns ?? []) {
    const isPk = Boolean(col.isPrimaryKey || pkCols.has(col.name))
    const fkTargets: string[] = []
    for (const fk of fkConstraints) {
      const idx = fk.columns.indexOf(col.name)
      if (idx !== -1 && fk.foreignTable) {
        const targetCol = fk.foreignColumns?.[idx] ?? fk.foreignColumns?.[0] ?? ''
        fkTargets.push(targetCol ? `${fk.foreignTable}.${targetCol}` : fk.foreignTable)
      }
    }

    let isUniqueSingle = false
    let isPartialUniqueOnly = false
    const compositeUniqueGroups: string[][] = []

    for (const uq of uniqueConstraints) {
      if (!uq.columns.includes(col.name)) continue
      if (uq.columns.length === 1) {
        if (uq.isPartial) {
          if (!isUniqueSingle) isPartialUniqueOnly = true
        } else {
          isUniqueSingle = true
          isPartialUniqueOnly = false
        }
      } else if (uq.columns.length > 1) {
        compositeUniqueGroups.push(uq.columns)
      }
    }

    map.set(col.name, {
      name: col.name,
      dataType: col.dataType,
      isPk,
      isFk: fkTargets.length > 0,
      fkTargets,
      isUniqueSingle,
      compositeUniqueGroups,
      isPartialUniqueOnly,
      nullable: isPk ? false : col.nullable !== false
    })
  }

  return map
}

/**
 * Infers exact relational cardinality from a FOREIGN KEY constraint:
 *  - If any non-partial PK or UNIQUE constraint on `fk.table` is a subset of `fk.columns`,
 *    at most 1 child row can point to each parent row -> `1:1`.
 *  - Otherwise multiple child rows can reference the same parent row -> `N:1` (parent `1:N`).
 *  - If any FK column is nullable -> parent reference is optional (`0..1`).
 */
export function inferFkCardinality(
  fk: ConstraintInfo,
  sourceTable: TableItem | undefined,
  allConstraints: ConstraintInfo[]
): FkCardinality {
  const fkColSet = new Set(fk.columns)
  const tableConstraints = allConstraints.filter((c) => c.table === fk.table)

  const isUniqueCovered =
    fk.columns.length > 0 &&
    tableConstraints.some((c) => {
      if (c.type !== 'PRIMARY KEY' && c.type !== 'UNIQUE') return false
      if (c.isPartial) return false
      if (c.columns.length === 0) return false
      return c.columns.every((col) => fkColSet.has(col))
    })

  const sourceCols = sourceTable?.columns ?? []
  const targetOptional = fk.columns.some((colName) => {
    const colMeta = sourceCols.find((c) => c.name === colName)
    return colMeta?.nullable === true
  })

  if (isUniqueCovered) {
    return {
      kind: '1:1',
      label: '1:1',
      detailedLabel: targetOptional ? '0..1 : 1' : '1 : 1',
      sourceMany: false,
      targetOptional
    }
  }

  return {
    kind: 'N:1',
    label: 'N:1',
    detailedLabel: targetOptional ? 'N : 0..1' : 'N : 1',
    sourceMany: true,
    targetOptional
  }
}

/**
 * Detects pure N:M junction (bridge) tables.
 * Avoids false positives on business entities like `transaction` that hold
 * two FKs plus domain columns (`title`, `amount`, `note`, etc.).
 */
export function detectJunctionTables(
  tables: TableItem[],
  constraints: ConstraintInfo[]
): Map<string, JunctionTableInfo> {
  const result = new Map<string, JunctionTableInfo>()

  for (const tbl of tables) {
    if (tbl.type !== 'table') continue
    const tblConstraints = constraints.filter((c) => c.table === tbl.name)
    const fks = tblConstraints.filter((c) => c.type === 'FOREIGN KEY' && c.foreignTable)
    if (fks.length < 2) continue

    const fkCols = new Set<string>()
    const relatedSet = new Set<string>()
    for (const fk of fks) {
      for (const col of fk.columns) fkCols.add(col)
      if (fk.foreignTable) relatedSet.add(fk.foreignTable)
    }

    const pk = tblConstraints.find((c) => c.type === 'PRIMARY KEY')
    const pkCols = pk?.columns ?? []

    // Case 1: Composite PK (>= 2 cols) fully covered by FK columns
    const compositePkIsFks =
      pkCols.length >= 2 && pkCols.every((col) => fkCols.has(col))

    // Case 2: Non-partial composite UNIQUE constraint covers >= 2 distinct FKs
    const compositeUqCoversFks = tblConstraints.some((c) => {
      if (c.type !== 'UNIQUE' || c.isPartial || c.columns.length < 2) return false
      const matchedFks = fks.filter((fk) => fk.columns.every((fc) => c.columns.includes(fc)))
      return matchedFks.length >= 2 && c.columns.every((col) => fkCols.has(col))
    })

    // Case 3: Pure bridge table with surrogate single PK and no extra domain columns
    const nonFkDomainCols = (tbl.columns ?? []).filter((col) => {
      if (fkCols.has(col.name)) return false
      if (col.isPrimaryKey || pkCols.includes(col.name)) return false
      if (AUDIT_COLUMNS.has(col.name.toLowerCase())) return false
      return true
    })
    const pureBridgeOnly = nonFkDomainCols.length === 0

    if (compositePkIsFks || (compositeUqCoversFks && nonFkDomainCols.length <= 1) || pureBridgeOnly) {
      result.set(tbl.name, {
        tableName: tbl.name,
        relatedTables: Array.from(relatedSet)
      })
    }
  }

  return result
}
