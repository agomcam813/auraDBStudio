/**
 * Computes the smallest positive integer (>= 1) not currently used by open SQL query tabs.
 * Example:
 *  - [] -> 1
 *  - [{ type: 'query', title: 'SQL 1' }] -> 2
 *  - [{ type: 'query', title: 'SQL 1' }, { type: 'query', title: 'SQL 3' }] -> 2
 *  - [{ type: 'table', title: 'user' }] -> 1
 */
export function getNextSqlTabNumber(tabs: Array<{ type: string; title: string }>): number {
  const used = new Set<number>()
  for (const tab of tabs) {
    if (tab.type !== 'query') continue
    const match = /^SQL\s+(\d+)$/i.exec(tab.title.trim())
    if (match) {
      const n = Number(match[1])
      if (Number.isInteger(n) && n >= 1) {
        used.add(n)
      }
    }
  }

  let candidate = 1
  while (used.has(candidate)) {
    candidate += 1
  }
  return candidate
}
