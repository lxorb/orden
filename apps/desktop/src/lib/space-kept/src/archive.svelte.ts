import {
  coveredBy,
  insideItsSpace,
  isNumber,
  isRecord,
  isString,
  Kept,
  relativeTo,
  samePath,
  stringList,
  within,
} from '../../platform/src/api'
import { carried, moving } from '../../file-ops/src/api'
import { Buried } from './item-meta.svelte'
import type { By, Calls, Said } from './pushing'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:archived'
const BURIED_KEY = 'orden:archived-buried'
const SETTLING = 700
const SPACES_KEY = 'orden:archived-spaces'
const MOST_SPACES = 500
type ArchiveMap = Record<string, number>
export const MOST_ARCHIVED = 1000
export function archiveMap(value: unknown): ArchiveMap {
  if (!isRecord(value)) return {}
  const kept: [string, number][] = []
  for (const [path, when] of Object.entries(value)) {
    if (kept.length >= MOST_ARCHIVED) break
    if (insideItsSpace(path) && isNumber(when) && Number.isSafeInteger(when) && when !== 0) {
      kept.push([path, when])
    }
  }
  return Object.fromEntries(kept)
}
function stampAfter(held: number | undefined, now: number): number {
  return Math.max(now, Math.abs(held ?? 0) + 1)
}
function changed(map: ArchiveMap, archive: readonly string[], restore: readonly string[], now: number): ArchiveMap {
  const put = archive.filter((path) => insideItsSpace(path))
  const back = restore.filter((path) => (map[path] ?? 0) > 0)
  if (!put.length && !back.length) return map
  const next = { ...map }
  for (const path of put) next[path] = stampAfter(next[path], now)
  for (const path of back) next[path] = -stampAfter(next[path], now)
  return trimmed(next, now)
}
export const REMEMBERED = 30 * 24 * 60 * 60 * 1000
export function trimmed(map: ArchiveMap, now: number): ArchiveMap {
  const entries = Object.entries(map).filter(([, when]) => when > 0 || now + when < REMEMBERED)
  if (entries.length > MOST_ARCHIVED) {
    entries.sort(([, one], [, other]) => Number(one > 0) - Number(other > 0) || Math.abs(one) - Math.abs(other))
    entries.splice(0, entries.length - MOST_ARCHIVED)
  }
  return entries.length === Object.keys(map).length ? map : Object.fromEntries(entries)
}
export function merged(theirs: ArchiveMap, mine: ArchiveMap, now: number): ArchiveMap {
  const out: ArchiveMap = { ...theirs }
  for (const [path, when] of Object.entries(mine)) {
    const other = out[path]
    const later = other === undefined || Math.abs(when) > Math.abs(other)
    if (later || (Math.abs(when) === Math.abs(other) && when > other)) out[path] = when
  }
  return trimmed(archiveMap(out), now)
}
function sameMap(one: ArchiveMap, other: ArchiveMap): boolean {
  const keys = Object.keys(one)
  return keys.length === Object.keys(other).length && keys.every((key) => one[key] === other[key])
}
function under(path: string, key: string, root: string): boolean {
  return !!key && within(key, path, root) !== null
}
const gravesOf = (saved: unknown): string[] | null => (Array.isArray(saved) ? saved.filter(isString) : null)
interface Rows {
  map: ArchiveMap
}
export class Archive extends SharedBySpace<Rows> {
  private live = new WeakMap<ArchiveMap, ReadonlySet<string>>()
  private readonly buried = new Buried(BURIED_KEY, gravesOf)
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      (one) => ({ map: archiveMap(one.map) }),
      { map: {} },
      {
        fold: (theirs, mine) => ({ map: merged(theirs.map, mine.map, Date.now()) }),
        same: (one, other) => sameMap(one.map, other.map),
        always: true,
      },
      { sending: SETTLING },
    )
  }
  of(root: string): ArchiveMap {
    return this.held(root).map
  }
  keysOf(root: string): ReadonlySet<string> {
    const map = this.of(root)
    let keys = this.live.get(map)
    if (!keys) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- one map's snapshot, replaced with the map
      keys = new Set(Object.keys(map).filter((path) => (map[path] ?? 0) > 0))
      this.live.set(map, keys)
    }
    return keys
  }
  get any(): boolean {
    const root = this.root()
    return root !== null && this.keysOf(root).size > 0
  }
  coverIn(root: string, path: string): string | null {
    return coveredBy(this.keysOf(root), relativeTo(root, path))
  }
  has(path: string): boolean {
    const root = this.root()
    return root !== null && this.coverIn(root, path) !== null
  }
  holdsIn(root: string, path: string): boolean {
    const at = relativeTo(root, path)
    return this.coverIn(root, path) !== null || [...this.keysOf(root)].some((one) => under(one, at, root))
  }
  moved(from: string, to: string, root = this.root(), into: string | null = root) {
    if (root === null || from === to) return
    const move = moving(from, to, root, into)
    const keys = [...this.keysOf(root)]
    const { left, went } = carried(
      keys,
      move,
      (one) => one,
      (_, path) => path,
    )
    if (left.length === keys.length) return
    const taken = keys.filter((one) => !left.includes(one))
    if (move.across) {
      this.change(root, [], taken)
      if (went.length) this.change(move.there, went, [])
    } else {
      this.change(root, went, taken)
    }
  }
  gone(path: string, root = this.root(), back?: string): void {
    if (root === null || !back) return
    const top = relativeTo(root, path)
    const keys = [...this.keysOf(root)].filter((one) => under(one, top, root))
    if (!top || !keys.length) return
    this.buried.put(
      back,
      keys.map((one) => within(top, one, root) ?? ''),
    )
    this.change(root, [], keys)
  }
  cameBack(path: string, root = this.root(), back?: string): void {
    const rests = back ? this.buried.take(back) : null
    if (root === null || !rests) return
    const top = relativeTo(root, path)
    const keys = rests.map((rest) => (rest ? `${top}/${rest}` : top))
    this.change(root, keys, [])
  }
  change(root: string, archive: readonly string[], restore: readonly string[]) {
    this.mine(root, ({ map }) => ({ map: changed(map, archive, restore, Date.now()) }))
  }
  adopt(root: string, theirs: unknown, account: string, readOnly = false): Promise<void> {
    return this.meets(root, { archived: theirs }, account, readOnly)
  }
  protected heard(_root: string, { archived }: Said) {
    return { map: archiveMap(archived) }
  }
  protected send(calls: Calls, by: By, spaceId: string, { map }: Rows, was: Said) {
    return calls.saveArchived(by, spaceId, map, was)
  }
}
export class ArchivedSpaces {
  private keeping: Kept<readonly string[]>
  constructor(heard?: () => void) {
    this.keeping = new Kept<readonly string[]>(SPACES_KEY, (saved) => stringList(saved)?.slice(0, MOST_SPACES) ?? [], {
      heard,
    })
  }
  get roots() {
    return this.keeping.value
  }
  has(root: string): boolean {
    return this.roots.some((one) => samePath(one, root))
  }
  set(root: string, archived: boolean): boolean {
    if (this.has(root) === archived) return false
    this.keeping.change((roots) => {
      const rest = roots.filter((one) => !samePath(one, root))
      return archived ? [...rest, root].slice(-MOST_SPACES) : rest
    })
    return true
  }
}
