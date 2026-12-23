import { KeptText } from '../../platform/src/api'
import type { Row } from './rows'
import { rowKey } from './kinds'

export type Scope = 'all' | 'here'
export const SCOPE_KEY = 'orden:palette-scope'
const kept = new KeptText<Scope>(SCOPE_KEY, (text) => (text === 'here' ? 'here' : 'all'))
export const keptScope = (): Scope => kept.now
export const keepScope = (scope: Scope): void => kept.change(() => scope)
const checked = (row: Row) => row.kind === 'command' && row.command.checked === true
export function distinct(rows: readonly Row[], shown: (row: Row) => string): Row[] {
  const at = new Map<string, number>()
  const out: Row[] = []
  for (const row of rows) {
    const key = `${row.kind}\n${rowKey(row) ?? shown(row)}`
    const kept = at.get(key)
    if (kept === undefined) {
      at.set(key, out.length)
      out.push(row)
    } else {
      const first = out.at(kept)
      if (checked(row) && !(first && checked(first))) out[kept] = row
    }
  }
  return out
}
