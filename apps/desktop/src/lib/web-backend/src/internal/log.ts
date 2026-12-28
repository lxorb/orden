import { hash32 } from '@orden/sync-core'
import type { InternalEntry, Named } from './difference'
import type { InternalTrashed, Stood } from './folder'

export interface Kept {
  paths: ReadonlyMap<string, Named>
  trashed: readonly InternalTrashed[]
}
interface Change {
  gen: number
  id?: string | undefined
  over?: number | undefined
  paths: Record<string, InternalEntry | null>
  trash: Record<string, InternalTrashed | null>
}
export type Told = Pick<Change, 'gen' | 'id' | 'over'>
export interface Log {
  changes: Change[]
  gen: number
  sum: number
  first: number
  whole: boolean
}
export const NOTHING: Kept = { paths: new Map(), trashed: [] }
export const stoodOf = (bytes: Uint8Array, before = 0): Stood => ({
  length: before + bytes.length,
  end: [...bytes.slice(-32)],
})
function apart<T>(before: ReadonlyMap<string, T>, after: ReadonlyMap<string, T>) {
  const gone = [...before].flatMap(([key, one]) => (after.has(key) ? [] : [one]))
  return { gone, now: [...after].flatMap(([key, one]) => (before.get(key) === one ? [] : [one])) }
}
const byId = ({ trashed }: Kept) => new Map(trashed.map((one) => [one.id, one]))
const summed = (after: number, line: string) => hash32(after, line)
const SUM = /,"sum":(\d+)\}$/
export function lineOf(before: Kept, after: Kept, { gen, id, over }: Told, last: number) {
  const paths = apart(before.paths, after.paths)
  const trash = apart(byId(before), byId(after))
  const line = JSON.stringify({
    index: 2,
    gen,
    id,
    over,
    paths: Object.fromEntries([
      ...paths.gone.map(({ path }) => [path, null] as const),
      ...paths.now.sort((a, b) => (a.path < b.path ? -1 : 1)).map(({ path, entry }) => [path, entry] as const),
    ]),
    trash: Object.fromEntries([
      ...trash.gone.map((one) => [one.id, null] as const),
      ...trash.now.map((one) => [one.id, one] as const),
    ]),
  }).slice(0, -1)
  const sum = summed(last, line)
  return { sum, bytes: new TextEncoder().encode(`${line},"sum":${String(sum)}}\n`) }
}
type Former = Told & { paths?: Change['paths']; trash?: InternalTrashed[]; end?: number }
export function slotOf({ paths, trashed }: Kept, { gen, id, over }: Told) {
  const all = Object.fromEntries([...paths.values()].map(({ path, entry }) => [path, entry]))
  const text = JSON.stringify({ index: 1, gen, id, over, paths: all, trash: trashed, end: gen })
  return { sum: summed(0, text), bytes: new TextEncoder().encode(text) }
}
function former(said: Former, sum: number) {
  const { gen, id, over, paths = {}, trash = [], end = gen } = said
  if (end !== gen) return 'torn'
  const change = { gen, id, over, paths, trash: Object.fromEntries(trash.map((one) => [one.id, one])) }
  return { changes: [change], gen, sum, first: 0, whole: true }
}
export function readLog(bytes: Uint8Array | null): Log | 'torn' | 'foreign' | null {
  if (!bytes) return null
  const text = new TextDecoder().decode(bytes)
  const lines = text.split('\n')
  let said: { index?: unknown; gen?: unknown } | null
  try {
    said = JSON.parse(lines[0] ?? '') as typeof said
  } catch {
    return 'torn'
  }
  if (typeof said?.gen !== 'number' || (said.index !== 1 && said.index !== 2)) return 'foreign'
  if (said.index === 1) return former(said as Former, summed(0, text))
  const changes: Change[] = []
  const log = { changes, gen: 0, sum: 0, first: 0, whole: false }
  for (const line of lines.slice(0, -1)) {
    const [end, sum] = SUM.exec(line) ?? ['', '']
    if (summed(log.sum, line.slice(0, line.length - end.length)) !== Number(sum || NaN)) break
    log.sum = Number(sum)
    changes.push(JSON.parse(line) as Change)
  }
  log.gen = changes.at(-1)?.gen ?? 0
  log.first = lines[0]?.length ?? 0
  const left = lines.slice(changes.length)
  log.whole = left.length > 1 || left[0] !== ''
  const later = left.some((line) => Number(/^\{"index":2,"gen":(\d+)/.exec(line)?.[1]) > log.gen + 1)
  return later || !changes.length ? 'torn' : log
}
