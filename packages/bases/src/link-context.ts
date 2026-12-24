import { noteAt, noteNamed } from '@orden/markdown/resolve'
import type { Context, Row } from './types'

export type LinkContext = Required<Pick<Context, 'resolve' | 'row' | 'backlinks'>>
interface Held {
  row: Row
  path: string
  aliases: string[]
}
interface Lookups {
  notes: Map<string, Held[]>
  byPath: Map<string, Row>
  linking: Map<string, string[]>
}
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const FROM_HERE = /^\.\.?\/|\.(md|markdown|mdown|mkd)$/i
const keyOf = (root: string, path: string) => `${root}\n${path}`
const aliasesOf = ({ note: { aliases } }: Row) =>
  [aliases].flat().flatMap((one) => (typeof one === 'string' && one.trim() ? [one] : []))
function gathered<T>(map: Map<string, T[]>, key: string, one: T) {
  const held = map.get(key)
  if (held) held.push(one)
  else map.set(key, [one])
}
function reached(look: Lookups, target: string, from: Row): Row | undefined {
  if (SCHEME.test(target)) return undefined
  const written = (target.split('#')[0] ?? target).trim().replace(/\\/g, '/')
  const find = FROM_HERE.test(written) ? noteAt : noteNamed
  return find(look.notes.get(from.root) ?? [], from.path, written)?.row
}
function lookups(rows: readonly Row[]): Lookups {
  const look: Lookups = { notes: new Map(), byPath: new Map(), linking: new Map() }
  for (const row of rows) {
    if (row.kind !== 'note') continue
    look.byPath.set(keyOf(row.root, row.path), row)
    gathered(look.notes, row.root, { row, path: row.path, aliases: aliasesOf(row) })
  }
  for (const row of look.byPath.values()) {
    const reaches = new Set(row.file.links.map((target) => reached(look, target, row)))
    for (const found of reaches) if (found) gathered(look.linking, keyOf(found.root, found.path), row.path)
  }
  return look
}
export function linkContext(rows: readonly Row[]): LinkContext {
  let made: Lookups | null = null
  const look = () => (made ??= lookups(rows))
  return {
    resolve: (target, from) => reached(look(), target, from)?.path ?? null,
    row: (path, root) => look().byPath.get(keyOf(root, path)),
    backlinks: (row) => look().linking.get(keyOf(row.root, row.path)) ?? [],
  }
}
