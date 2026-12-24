import { asSpelled, foldName } from '@orden/markdown/links'
import type { Context, Row } from './types'

export type LinkContext = Required<Pick<Context, 'resolve' | 'row' | 'backlinks'>>
interface Held {
  row: Row
  path: string
  folded: string
  depth: number
}
const OWN = /\.(md|markdown|mdown|mkd)$/i
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const comparable = (path: string): string => foldName(path.replace(/\\/g, '/').replace(OWN, ''))
const lastOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))
function within(folder: string, target: string): string {
  const parts = folder.split('/').filter(Boolean)
  for (const part of target.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}
const keyOf = (root: string, path: string) => `${root}\n${path}`
const shallowestFirst = (a: Held, b: Held) => a.depth - b.depth || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
const aliasesOf = ({ note: { aliases } }: Row) =>
  [aliases].flat().flatMap((one) => (typeof one === 'string' && one.trim() ? [one] : []))
function gathered<T>(map: Map<string, T[]>, key: string, one: T) {
  const held = map.get(key)
  if (held) held.push(one)
  else map.set(key, [one])
}
function lookups(rows: readonly Row[]) {
  const notes = rows.filter((row) => row.kind === 'note')
  const byPath = new Map(notes.map((row) => [keyOf(row.root, row.path), row]))
  const folded = new Map<string, Held[]>()
  const byName = new Map<string, Held[]>()
  const byAlias = new Map<string, Held[]>()
  const held = notes.map((row): Held => {
    const { path } = row
    return { row, path, folded: comparable(path), depth: path.split('/').length }
  })
  for (const one of held.sort(shallowestFirst)) {
    const { root } = one.row
    gathered(folded, keyOf(root, one.folded), one)
    gathered(byName, keyOf(root, lastOf(one.folded)), one)
    for (const alias of aliasesOf(one.row)) gathered(byAlias, keyOf(root, comparable(alias)), one)
  }
  const shallowest = new Map<string, Held | undefined>()
  const reached = (target: string, { root, path: from }: Row): Held | undefined => {
    const written = (target.split('#')[0] ?? target).trim().replace(/\\/g, '/')
    if (!written) return undefined
    const twins = (path: string) => folded.get(keyOf(root, comparable(path)))
    const spelled = (found: Held | undefined, by: string) => found && asSpelled(found, twins(found.path), by)
    const exact = (path: string) => spelled(twins(path)?.[0], path)
    const here = folderOf(from)
    if (/^\.\.?\//.test(written)) return exact(within(here, written))
    if (written.startsWith('/')) return exact(within('', written))
    const besideAsWritten = OWN.test(written) && exact(within(here, written))
    if (besideAsWritten) return besideAsWritten
    const wanted = comparable(written)
    const matches = (one: Held) => one.folded === wanted || one.folded.endsWith(`/${wanted}`)
    const beside = exact(within(here, lastOf(written)))
    if (beside && matches(beside)) return spelled(beside, written)
    const key = keyOf(root, wanted)
    if (!shallowest.has(key)) shallowest.set(key, byName.get(keyOf(root, lastOf(wanted)))?.find(matches))
    const aliased = byAlias.get(key)
    return spelled(shallowest.get(key), written) ?? aliased?.find((one) => folderOf(one.path) === here) ?? aliased?.[0]
  }
  const linking = new Map<string, string[]>()
  for (const row of notes) {
    const targets = row.file.links.filter((target) => !SCHEME.test(target))
    for (const one of new Set(targets.map((target) => reached(target, row)))) {
      if (one) gathered(linking, keyOf(row.root, one.path), row.path)
    }
  }
  return { byPath, reached, linking }
}
export function linkContext(rows: readonly Row[]): LinkContext {
  let made: ReturnType<typeof lookups> | undefined
  const look = () => (made ??= lookups(rows))
  return {
    resolve: (target, from) => (SCHEME.test(target) ? null : (look().reached(target, from)?.path ?? null)),
    row: (path, root) => look().byPath.get(keyOf(root, path)),
    backlinks: (row) => look().linking.get(keyOf(row.root, row.path)) ?? [],
  }
}
