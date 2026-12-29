import { LONGEST_PATH, staysInside } from '@orden/markdown/paths'
import { isIcon, isName } from '@orden/sync-core'
import {
  byteLength,
  type Env,
  isObject,
  isWebNote,
  listIn,
  now,
  objectIn,
  type Reached,
} from '../../../sync-server/src/api'
import { type Telling, UNTOLD } from '../activity'

export const MOST_BYTES = {
  sort: 32,
  graph: 4 * 1024,
  excluded: 16 * 1024,
  files: 32 * 1024,
  icons: 1024 * 1024,
  arranged: 32 * 1024,
  archived: 96 * 1024,
}
export function fits(written: string, column: keyof typeof MOST_BYTES): boolean {
  return byteLength(written) <= MOST_BYTES[column]
}
export const stamped = (at: string): string => `updated_at = max(updated_at + 1, ${at})`
type Column = 'archived' | 'arranged' | 'excluded' | 'files' | 'graph' | 'icons' | 'sort' | 'tints'
export async function writeColumns(
  env: Env,
  space: Reached,
  written: Partial<Record<Column, string>>,
  onlyOver = false,
  { ahead, behind }: Telling = UNTOLD,
): Promise<boolean> {
  const columns = Object.keys(written) as Column[]
  const write = env.DB.prepare(
    `update spaces set ${columns.map((one) => `${one} = ?`).join(', ')}, ${stamped('?')}
      where id = ?${onlyOver ? columns.map((one) => ` and ${one} = ?`).join('') : ''}`,
  ).bind(...Object.values(written), now(), space.id, ...(onlyOver ? columns.map((one) => space[one]) : []))
  const done = await env.DB.batch([...ahead, write, ...behind])
  return !!done[ahead.length]?.meta.changes
}
export const CHANGED_SINCE = 'that has changed since'
const sorted = (_: string, one: unknown) =>
  isObject(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one
const said = (one: unknown) => JSON.stringify(one, sorted)
export const isBasedOn = (was: unknown, held: Record<string, unknown>, written = Object.keys(held)): boolean =>
  isObject(was) && written.every((column) => said(was[column]) === said(held[column]))

export const isPlace = (path: unknown): path is string =>
  typeof path === 'string' && path.length <= LONGEST_PATH && staysInside(path)

function mapOf<T>(sent: unknown, most: number, keep: (value: unknown, path: string) => T | null): Record<string, T> {
  const kept: [string, T][] = []
  for (const [path, value] of Object.entries(isObject(sent) ? sent : {})) {
    if (kept.length === most) break
    const held = isPlace(path) ? keep(value, path) : null
    if (held !== null) kept.push([path, held])
  }
  return Object.fromEntries(kept)
}
function onceEach(sent: unknown, most: number, fine: (one: unknown) => one is string): string[] {
  return [...new Set(Array.isArray(sent) ? sent.filter(fine) : [])].slice(0, most)
}

export const MOST_ARRANGED = 200
const MOST_NAMES = 500
const everybodySees = (name: unknown): name is string => isName(name) && !isWebNote({ path: name })
const ordersOf = (sent: unknown, fine: (name: unknown) => name is string) =>
  mapOf(sent, MOST_ARRANGED, (names) => {
    const kept = onceEach(names, MOST_NAMES, fine)
    return kept.length ? kept : null
  })
export const arrangedOf = (sent: unknown) => ordersOf(sent, isName)
export const readArranged = (raw: string) => ordersOf(objectIn(raw), everybodySees)

export const MOST_ARCHIVED = 1000
export const archivedOf = (sent: unknown) =>
  mapOf(sent, MOST_ARCHIVED, (when, path) => (path && when && Number.isSafeInteger(when) ? (when as number) : null))
export const readArchived = (raw: string) => archivedOf(objectIn(raw))

export const MOST_EXCLUDED = 200
export const excludedOf = (sent: unknown) =>
  onceEach(sent, MOST_EXCLUDED, (path): path is string => !!path && isPlace(path))
export const readExcluded = (raw: string) => excludedOf(listIn(raw))

export const MOST_DRESSED = 400
export const isTint = (value: string) => /^[a-z][a-z-]{0,31}$/.test(value)
export const iconsOf = (sent: unknown) =>
  mapOf(sent, MOST_DRESSED, (icon, path) => (path && typeof icon === 'string' && isIcon(icon) ? icon : null))
export const tintsOf = (sent: unknown) =>
  mapOf(sent, MOST_DRESSED, (tint, path) => (path && typeof tint === 'string' && isTint(tint) ? tint : null))
export const readIcons = (raw: string) => iconsOf(objectIn(raw))
export const readTints = (raw: string) => tintsOf(objectIn(raw))

export const SORTS = ['name', 'name-desc', 'modified-desc', 'modified-asc', 'created-desc', 'created-asc', 'manual']
export const readSort = (raw: string) => (SORTS.includes(raw) ? raw : 'name')

export const MOST_GROUPS = 6
export const LONGEST_QUERY = 200
const SWITCHES = ['orphans', 'attachments', 'gather', 'arrows', 'sized'] as const
const DIALS = [
  ['spread', 0.25, 4, 'any'],
  ['fade', 0.25, 4, 'any'],
  ['distance', 12, 96, 'whole'],
  ['push', 40, 400, 'whole'],
  ['lines', 1, 3, 'whole'],
  ['depth', 1, 5, 'whole'],
] as const
type Graph = { filter?: string; groups?: { query: string; colour: number }[] } & Partial<
  Record<(typeof SWITCHES)[number], boolean> & Record<(typeof DIALS)[number][0], number>
>
function heldTo(value: unknown, least: number, most: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : null
}
export function graphOf(sent: unknown): Graph {
  const given = isObject(sent) ? sent : {}
  const out: Graph = {}
  if (typeof given.filter === 'string') out.filter = given.filter.slice(0, LONGEST_QUERY)
  if (Array.isArray(given.groups)) {
    out.groups = given.groups
      .filter((one): one is { query: string; colour: unknown } => isObject(one) && typeof one.query === 'string')
      .slice(0, MOST_GROUPS)
      .map(({ query, colour }) => ({
        query: query.slice(0, LONGEST_QUERY),
        colour: Math.round(heldTo(colour, 1, MOST_GROUPS) ?? 1),
      }))
  }
  for (const name of SWITCHES) {
    const on = given[name]
    if (typeof on === 'boolean') out[name] = on
  }
  for (const [name, least, most, steps] of DIALS) {
    const held = heldTo(given[name], least, most)
    if (held !== null) out[name] = steps === 'whole' ? Math.round(held) : held
  }
  return out
}
export const readGraph = (raw: string) => graphOf(objectIn(raw))
