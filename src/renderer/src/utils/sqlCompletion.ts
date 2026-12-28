import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete'
import type { DbDialect, SchemaItem, TableItem } from '@shared/types'

const STRICT_RESERVED_WORDS = new Set([
  'user',
  'order',
  'group',
  'select',
  'from',
  'where',
  'table',
  'default',
  'limit',
  'offset',
  'join',
  'on',
  'case',
  'when',
  'then',
  'else',
  'end',
  'union',
  'check',
  'references',
  'constraint',
  'primary',
  'foreign',
  'unique',
  'into',
  'having',
  'distinct',
  'all'
])

const CLAUSE_STOP_KEYWORDS = new Set([
  'where',
  'on',
  'set',
  'join',
  'left',
  'right',
  'inner',
  'full',
  'outer',
  'cross',
  'natural',
  'order',
  'group',
  'having',
  'limit',
  'offset',
  'values',
  'returning',
  'union',
  'except',
  'intersect',
  'window',
  'for',
  'using',
  'fetch',
  'into',
  'from',
  'select',
  'update',
  'delete'
])

export function needsIdentifierQuoting(ident: string, _dialect: DbDialect): boolean {
  if (!ident) return false
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) return true
  return STRICT_RESERVED_WORDS.has(ident.toLowerCase())
}

export function quoteIfNeeded(ident: string, dialect: DbDialect): string {
  if (!needsIdentifierQuoting(ident, dialect)) return ident
  if (dialect === 'mysql') {
    return `\`${ident.replace(/`/g, '``')}\``
  }
  return `"${ident.replace(/"/g, '""')}"`
}

function unquoteIdent(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === '`' && last === '`')) {
      const quote = first
      return trimmed.slice(1, -1).replace(new RegExp(quote + quote, 'g'), quote)
    }
  }
  return trimmed
}

/**
 * Extracts the full SQL statement enclosing `offset`, splitting on top-level `;`
 * outside strings, quoted identifiers, and line/block comments.
 */
export function getStatementAtOffset(sql: string, offset: number): string {
  const clamped = Math.max(0, Math.min(offset, sql.length))
  let start = 0
  let i = 0
  const n = sql.length

  while (i < n) {
    const ch = sql[i]
    const next = sql[i + 1]

    if (ch === '-' && next === '-') {
      i += 2
      while (i < n && sql[i] !== '\n') i++
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i++
      while (i < n) {
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      continue
    }
    if (ch === ';') {
      if (i >= clamped) {
        return sql.slice(start, i)
      }
      start = i + 1
    }
    i++
  }

  return sql.slice(start)
}

interface SqlToken {
  kind: 'word' | 'quoted' | 'dot' | 'comma' | 'paren' | 'other'
  raw: string
  value: string
}

function tokenizeStatement(statementSql: string): SqlToken[] {
  const tokens: SqlToken[] = []
  let i = 0
  const n = statementSql.length

  while (i < n) {
    const ch = statementSql[i]
    const next = statementSql[i + 1]

    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '-' && next === '-') {
      i += 2
      while (i < n && statementSql[i] !== '\n') i++
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(statementSql[i] === '*' && statementSql[i + 1] === '/')) i++
      i += 2
      continue
    }
    // Single-quoted SQL string literal: skip content completely so words inside don't confuse parser
    if (ch === "'") {
      i++
      while (i < n) {
        if (statementSql[i] === "'") {
          if (statementSql[i + 1] === "'") {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      tokens.push({ kind: 'other', raw: "''", value: '' })
      continue
    }
    // Double-quoted or backtick identifier: preserve it!
    if (ch === '"' || ch === '`') {
      const quote = ch
      let raw = quote
      i++
      while (i < n) {
        raw += statementSql[i]
        if (statementSql[i] === quote) {
          if (statementSql[i + 1] === quote) {
            raw += statementSql[i + 1]
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      tokens.push({ kind: 'quoted', raw, value: unquoteIdent(raw) })
      continue
    }
    if (ch === '.') {
      tokens.push({ kind: 'dot', raw: '.', value: '.' })
      i++
      continue
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', raw: ',', value: ',' })
      i++
      continue
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', raw: ch, value: ch })
      i++
      continue
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      let raw = ch
      i++
      while (i < n && /[a-zA-Z0-9_$]/.test(statementSql[i])) {
        raw += statementSql[i]
        i++
      }
      tokens.push({ kind: 'word', raw, value: raw })
      continue
    }

    tokens.push({ kind: 'other', raw: ch, value: ch })
    i++
  }

  return tokens
}

export interface TableReference {
  schema?: string
  table: string
  alias?: string
}

function isIdentToken(tok: SqlToken | undefined): tok is SqlToken {
  return Boolean(tok && (tok.kind === 'word' || tok.kind === 'quoted'))
}

export function extractTableReferences(statementSql: string): {
  refs: TableReference[]
  aliasMap: Map<string, { schema?: string; table: string }>
} {
  const tokens = tokenizeStatement(statementSql)
  const refs: TableReference[] = []
  const aliasMap = new Map<string, { schema?: string; table: string }>()

  const readTableRef = (startIndex: number): { ref: TableReference; nextIndex: number } | null => {
    let idx = startIndex
    const first = tokens[idx]
    if (!isIdentToken(first)) return null
    if (first.kind === 'word' && (first.value.toLowerCase() === 'only')) {
      idx++
      if (!isIdentToken(tokens[idx])) return null
    }

    const part1 = tokens[idx]
    if (!isIdentToken(part1)) return null
    // Ignore subqueries or clause keywords in table position
    if (part1.kind === 'word' && CLAUSE_STOP_KEYWORDS.has(part1.value.toLowerCase())) {
      return null
    }

    let schema: string | undefined
    let table = part1.value
    idx++

    if (tokens[idx]?.kind === 'dot' && isIdentToken(tokens[idx + 1])) {
      schema = table
      table = tokens[idx + 1].value
      idx += 2
    }

    let alias: string | undefined
    const maybeAs = tokens[idx]
    if (maybeAs && maybeAs.kind === 'word' && maybeAs.value.toLowerCase() === 'as') {
      const aliasTok = tokens[idx + 1]
      if (isIdentToken(aliasTok)) {
        alias = aliasTok.value
        idx += 2
      }
    } else if (isIdentToken(maybeAs)) {
      if (
        maybeAs.kind === 'quoted' ||
        !CLAUSE_STOP_KEYWORDS.has(maybeAs.value.toLowerCase())
      ) {
        alias = maybeAs.value
        idx++
      }
    }

    const ref: TableReference = { schema, table, alias }
    refs.push(ref)
    if (alias) {
      aliasMap.set(alias.toLowerCase(), { schema, table })
    }
    return { ref, nextIndex: idx }
  }

  let i = 0
  while (i < tokens.length) {
    const tok = tokens[i]
    if (tok.kind === 'word') {
      const kw = tok.value.toLowerCase()
      if (kw === 'from') {
        i++
        while (i < tokens.length) {
          if (tokens[i]?.kind === 'paren' && tokens[i].raw === '(') {
            // Skip subquery body only after entering — inner FROM will be scanned sequentially
            break
          }
          const parsed = readTableRef(i)
          if (!parsed) break
          i = parsed.nextIndex
          if (tokens[i]?.kind === 'comma') {
            i++
            continue
          }
          break
        }
        continue
      }
      if (kw === 'join' || kw === 'update' || kw === 'into') {
        const parsed = readTableRef(i + 1)
        if (parsed) {
          i = parsed.nextIndex
          continue
        }
      }
    }
    i++
  }

  return { refs, aliasMap }
}

function findTablesByName(
  schemas: SchemaItem[],
  tableName: string,
  schemaName?: string,
  preferredSchemas: Set<string> = new Set()
): TableItem[] {
  const lowerTable = tableName.toLowerCase()
  const lowerSchema = schemaName?.toLowerCase()
  const matches: TableItem[] = []

  for (const s of schemas) {
    if (lowerSchema && s.name.toLowerCase() !== lowerSchema) continue
    for (const t of s.tables) {
      if (t.name.toLowerCase() === lowerTable) {
        matches.push(t)
      }
    }
  }

  if (matches.length <= 1) return matches

  return matches.sort((a, b) => {
    const score = (t: TableItem) => {
      const ls = t.schema.toLowerCase()
      if (preferredSchemas.has(ls)) return 0
      if (ls === 'public' || ls === 'main') return 1
      return 2
    }
    return score(a) - score(b)
  })
}

function makeColumnCompletion(
  colName: string,
  dataType: string,
  isPrimaryKey: boolean | undefined,
  dialect: DbDialect,
  boost: number,
  detailPrefix?: string
): Completion {
  const typeLabel = isPrimaryKey ? `${dataType} · PK` : dataType
  const detail = detailPrefix ? `${detailPrefix} · ${typeLabel}` : typeLabel
  const quoted = quoteIfNeeded(colName, dialect)
  return {
    label: colName,
    type: 'property',
    detail,
    apply: quoted,
    boost
  }
}

function dedupeCompletions(options: Completion[]): Completion[] {
  const seen = new Set<string>()
  const result: Completion[] = []
  for (const opt of options) {
    const key = `${opt.type ?? ''}\0${opt.label.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(opt)
  }
  return result
}

const IDENT_PART = '(?:"(?:""|[^"])*"|`(?:``|[^`])*`|[a-zA-Z_$][a-zA-Z0-9_$]*)'
const TWO_DOT_REGEX = new RegExp(`(${IDENT_PART})\\s*\\.\\s*(${IDENT_PART})\\s*\\.\\s*([a-zA-Z0-9_$]*)$`)
const ONE_DOT_REGEX = new RegExp(`(${IDENT_PART})\\s*\\.\\s*([a-zA-Z0-9_$]*)$`)
const WORD_REGEX = /([a-zA-Z_$][a-zA-Z0-9_$]*)$/

export function resolveSqlCompletions(
  docText: string,
  pos: number,
  schemas: SchemaItem[],
  dialect: DbDialect,
  explicit = false
): CompletionResult | null {
  const before = docText.slice(0, pos)
  const statement = getStatementAtOffset(docText, pos)
  const { refs, aliasMap } = extractTableReferences(statement)
  const preferredSchemas = new Set(
    refs.map((r) => r.schema?.toLowerCase()).filter((s): s is string => Boolean(s))
  )

  // Case 1: schema.table.<colPrefix>
  const twoDotMatch = TWO_DOT_REGEX.exec(before)
  if (twoDotMatch) {
    const schemaIdent = unquoteIdent(twoDotMatch[1])
    const tableIdent = unquoteIdent(twoDotMatch[2])
    const colPrefix = twoDotMatch[3] ?? ''
    const matchedTables = findTablesByName(schemas, tableIdent, schemaIdent, preferredSchemas)
    const options: Completion[] = []
    for (const tbl of matchedTables) {
      for (const col of tbl.columns ?? []) {
        options.push(makeColumnCompletion(col.name, col.dataType, col.isPrimaryKey, dialect, 95))
      }
    }
    if (options.length === 0) return null
    return {
      from: pos - colPrefix.length,
      options: dedupeCompletions(options),
      validFor: /^[\w$]*$/
    }
  }

  // Case 2: qualifier.<prefix> (alias, table, or schema)
  const oneDotMatch = ONE_DOT_REGEX.exec(before)
  if (oneDotMatch) {
    const qualifier = unquoteIdent(oneDotMatch[1])
    const lowerQualifier = qualifier.toLowerCase()
    const colPrefix = oneDotMatch[2] ?? ''
    const options: Completion[] = []

    // 2a. Alias match from current SQL statement
    const aliasTarget = aliasMap.get(lowerQualifier)
    if (aliasTarget) {
      const matched = findTablesByName(
        schemas,
        aliasTarget.table,
        aliasTarget.schema,
        preferredSchemas
      )
      for (const tbl of matched) {
        for (const col of tbl.columns ?? []) {
          options.push(makeColumnCompletion(col.name, col.dataType, col.isPrimaryKey, dialect, 95))
        }
      }
    }

    // 2b. Direct table name match
    const tableMatches = findTablesByName(schemas, qualifier, undefined, preferredSchemas)
    for (const tbl of tableMatches) {
      for (const col of tbl.columns ?? []) {
        options.push(
          makeColumnCompletion(
            col.name,
            col.dataType,
            col.isPrimaryKey,
            dialect,
            aliasTarget ? 88 : 90
          )
        )
      }
    }

    // 2c. Schema match -> suggest tables and views
    const matchedSchema = schemas.find((s) => s.name.toLowerCase() === lowerQualifier)
    if (matchedSchema) {
      for (const tbl of matchedSchema.tables) {
        options.push({
          label: tbl.name,
          type: 'class',
          detail: tbl.type === 'view' ? 'vista' : 'tabla',
          apply: quoteIfNeeded(tbl.name, dialect),
          boost: 80
        })
      }
    }

    if (options.length === 0) return null
    return {
      from: pos - colPrefix.length,
      options: dedupeCompletions(options),
      validFor: /^[\w$]*$/
    }
  }

  // Case 3: unqualified word prefix
  const wordMatch = WORD_REGEX.exec(before)
  const wordPrefix = wordMatch ? wordMatch[1] : ''
  if (!wordPrefix && !explicit) {
    return null
  }

  const options: Completion[] = []

  // 3a. Columns of referenced tables in current statement
  for (const ref of refs) {
    const matched = findTablesByName(schemas, ref.table, ref.schema, preferredSchemas)
    for (const tbl of matched) {
      for (const col of tbl.columns ?? []) {
        options.push(
          makeColumnCompletion(col.name, col.dataType, col.isPrimaryKey, dialect, 75, tbl.name)
        )
      }
    }
    if (ref.alias) {
      options.push({
        label: ref.alias,
        type: 'variable',
        detail: `alias → ${ref.schema ? `${ref.schema}.${ref.table}` : ref.table}`,
        boost: 70
      })
    }
  }

  // 3b. All tables across schemas
  for (const s of schemas) {
    for (const tbl of s.tables) {
      options.push({
        label: tbl.name,
        type: 'class',
        detail: s.name,
        apply: quoteIfNeeded(tbl.name, dialect),
        boost: 55
      })
    }
    // 3c. Schema names
    options.push({
      label: s.name,
      type: 'namespace',
      detail: 'esquema',
      boost: 45
    })
  }

  const deduped = dedupeCompletions(options)
  if (deduped.length === 0) return null

  return {
    from: pos - wordPrefix.length,
    options: deduped,
    validFor: /^[\w$]*$/
  }
}

export function createSqlCompletionSource(
  schemas: SchemaItem[],
  dialect: DbDialect
): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    return resolveSqlCompletions(
      context.state.doc.toString(),
      context.pos,
      schemas,
      dialect,
      context.explicit
    )
  }
}
