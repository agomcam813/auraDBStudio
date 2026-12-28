import type { DbDialect, TableDataRequest, TableMutation } from '@shared/types'

export function quoteIdent(ident: string, dialect: DbDialect): string {
  if (dialect === 'mysql') {
    return `\`${ident.replace(/`/g, '``')}\``
  }
  return `"${ident.replace(/"/g, '""')}"`
}

export function buildTableRef(schema: string, table: string, dialect: DbDialect): string {
  const trimmedSchema = (schema ?? '').trim()
  if (!trimmedSchema || (dialect === 'sqlite' && trimmedSchema === 'main')) {
    return quoteIdent(table, dialect)
  }
  return `${quoteIdent(trimmedSchema, dialect)}.${quoteIdent(table, dialect)}`
}

function normalizeParam(val: unknown): unknown {
  return val === undefined ? null : val
}

function toHexString(bytes: Uint8Array): string {
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

export function formatSqlLiteral(val: unknown, dialect: DbDialect): string {
  if (val === null || val === undefined) return 'NULL'
  if (typeof val === 'boolean') {
    if (dialect === 'sqlite') return val ? '1' : '0'
    return val ? 'TRUE' : 'FALSE'
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL'
  }
  if (typeof val === 'bigint') {
    return val.toString()
  }
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return 'NULL'
    return `'${val.toISOString().replace(/'/g, "''")}'`
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(val)) {
    const hex = toHexString(val)
    return dialect === 'postgres' ? `'\\x${hex}'::bytea` : `X'${hex}'`
  }
  if (val instanceof Uint8Array) {
    const hex = toHexString(val)
    return dialect === 'postgres' ? `'\\x${hex}'::bytea` : `X'${hex}'`
  }
  if (typeof val === 'object') {
    const json = JSON.stringify(val)
    const escaped =
      dialect === 'mysql'
        ? json.replace(/\\/g, '\\\\').replace(/'/g, "''")
        : json.replace(/'/g, "''")
    return `'${escaped}'`
  }
  const str = String(val)
  const escaped =
    dialect === 'mysql'
      ? str.replace(/\\/g, '\\\\').replace(/'/g, "''")
      : str.replace(/'/g, "''")
  return `'${escaped}'`
}

function placeholder(index: number, dialect: DbDialect): string {
  return dialect === 'postgres' ? `$${index}` : '?'
}

function stripTrailingSemicolons(clause: string): string {
  return clause.trim().replace(/;+\s*$/, '').trim()
}

export function buildSelectQuery(
  req: TableDataRequest,
  dialect: DbDialect
): { sql: string; countSql: string } {
  const tableRef = buildTableRef(req.schema, req.table, dialect)
  const rawWhere = req.whereClause ? stripTrailingSemicolons(req.whereClause) : ''
  const whereSql = rawWhere ? ` WHERE ${rawWhere}` : ''

  const sortDir: 'ASC' | 'DESC' =
    typeof req.sortDir === 'string' && req.sortDir.toUpperCase() === 'DESC' ? 'DESC' : 'ASC'
  const orderSql =
    req.sortColumn && req.sortColumn.trim().length > 0
      ? ` ORDER BY ${quoteIdent(req.sortColumn, dialect)} ${sortDir}`
      : ''

  const limit = Number.isFinite(req.limit) && req.limit >= 0 ? Math.floor(req.limit) : 100
  const offset = Number.isFinite(req.offset) && req.offset >= 0 ? Math.floor(req.offset) : 0

  const sql = `SELECT * FROM ${tableRef}${whereSql}${orderSql} LIMIT ${limit} OFFSET ${offset}`
  const countSql = `SELECT COUNT(*) AS total FROM ${tableRef}${whereSql}`
  return { sql, countSql }
}

function buildWhereClauseFromPk(
  primaryKeyValues: Record<string, unknown>,
  dialect: DbDialect,
  startIndex: number
): { whereSql: string; wherePreview: string; params: unknown[] } {
  const entries = Object.entries(primaryKeyValues)
  if (entries.length === 0) {
    throw new Error('Primary key values are required for update/delete mutations')
  }

  const sqlParts: string[] = []
  const previewParts: string[] = []
  const params: unknown[] = []
  let idx = startIndex

  for (const [col, rawVal] of entries) {
    const quotedCol = quoteIdent(col, dialect)
    const val = normalizeParam(rawVal)
    if (val === null) {
      sqlParts.push(`${quotedCol} IS NULL`)
      previewParts.push(`${quotedCol} IS NULL`)
    } else {
      sqlParts.push(`${quotedCol} = ${placeholder(idx, dialect)}`)
      previewParts.push(`${quotedCol} = ${formatSqlLiteral(val, dialect)}`)
      params.push(val)
      idx += 1
    }
  }

  return {
    whereSql: sqlParts.join(' AND '),
    wherePreview: previewParts.join(' AND '),
    params
  }
}

export function buildMutationQuery(
  mutation: TableMutation,
  schema: string,
  table: string,
  dialect: DbDialect
): { sql: string; params: unknown[]; previewSql: string } {
  const tableRef = buildTableRef(schema, table, dialect)

  if (mutation.type === 'insert') {
    const entries = Object.entries(mutation.values)
    if (entries.length === 0) {
      const emptySql =
        dialect === 'mysql'
          ? `INSERT INTO ${tableRef} () VALUES ()`
          : `INSERT INTO ${tableRef} DEFAULT VALUES`
      return { sql: emptySql, params: [], previewSql: emptySql }
    }

    const cols: string[] = []
    const placeholders: string[] = []
    const literals: string[] = []
    const params: unknown[] = []

    entries.forEach(([col, rawVal], i) => {
      const val = normalizeParam(rawVal)
      cols.push(quoteIdent(col, dialect))
      placeholders.push(placeholder(i + 1, dialect))
      literals.push(formatSqlLiteral(val, dialect))
      params.push(val)
    })

    const colList = cols.join(', ')
    return {
      sql: `INSERT INTO ${tableRef} (${colList}) VALUES (${placeholders.join(', ')})`,
      params,
      previewSql: `INSERT INTO ${tableRef} (${colList}) VALUES (${literals.join(', ')})`
    }
  }

  if (mutation.type === 'update') {
    const changeEntries = Object.entries(mutation.changes)
    if (changeEntries.length === 0) {
      throw new Error('Update mutation requires at least one column change')
    }

    const setSqlParts: string[] = []
    const setPreviewParts: string[] = []
    const params: unknown[] = []
    let idx = 1

    for (const [col, rawVal] of changeEntries) {
      const val = normalizeParam(rawVal)
      const quotedCol = quoteIdent(col, dialect)
      setSqlParts.push(`${quotedCol} = ${placeholder(idx, dialect)}`)
      setPreviewParts.push(`${quotedCol} = ${formatSqlLiteral(val, dialect)}`)
      params.push(val)
      idx += 1
    }

    const { whereSql, wherePreview, params: whereParams } = buildWhereClauseFromPk(
      mutation.primaryKeyValues,
      dialect,
      idx
    )
    params.push(...whereParams)

    return {
      sql: `UPDATE ${tableRef} SET ${setSqlParts.join(', ')} WHERE ${whereSql}`,
      params,
      previewSql: `UPDATE ${tableRef} SET ${setPreviewParts.join(', ')} WHERE ${wherePreview}`
    }
  }

  // delete
  const { whereSql, wherePreview, params } = buildWhereClauseFromPk(
    mutation.primaryKeyValues,
    dialect,
    1
  )
  return {
    sql: `DELETE FROM ${tableRef} WHERE ${whereSql}`,
    params,
    previewSql: `DELETE FROM ${tableRef} WHERE ${wherePreview}`
  }
}

export function previewMutations(
  mutations: TableMutation[],
  schema: string,
  table: string,
  dialect: DbDialect
): string[] {
  return mutations.map((mutation) => buildMutationQuery(mutation, schema, table, dialect).previewSql)
}
