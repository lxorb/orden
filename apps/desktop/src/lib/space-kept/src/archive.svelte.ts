import {
  insideItsSpace,
  relativeTo,
  within,
  isNumber,
  isRecord,
  type Folded,
  spacesOf,
  Kept,
  type Later,
  whenQuiet,
  without,
  coveredBy,
} from '../../platform/src/api'
import { carried, moving } from '../../file-ops/src/api'

export const STORAGE_KEY = 'orden:archived'
export type ArchiveMap = Record<string, number>
export const MOST_ARCHIVED = 1000
const SETTLING = 700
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
function under(path: string, key: string, root: string): boolean {
  return !!key && within(key, path, root) !== null
}
interface Held extends Folded {
  map: ArchiveMap
}
function read(saved: unknown): Record<string, Held> {
  return spacesOf(saved, (one) => ({ map: archiveMap(one.map) }))
}
const EMPTY: ArchiveMap = {}
export class Archive {
  private keeping = new Kept(STORAGE_KEY, read)
  private get spaces() {
    return this.keeping.value
  }
  private set spaces(value) {
    this.keeping.value = value
  }
  private live = new WeakMap<ArchiveMap, ReadonlySet<string>>()
  private pushing: Record<string, Later> = {}
  constructor(private readonly root: () => string | null) {}
  reread() {
    this.keeping.reread()
  }
  of(root: string): ArchiveMap {
    return this.spaces[root]?.map ?? EMPTY
  }
  account(root: string): string | null {
    return this.spaces[root]?.account ?? null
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
      void this.change(root, [], taken)
      if (went.length) void this.change(move.there, went, [])
    } else {
      void this.change(root, went, taken)
    }
  }
  change(root: string, archive: readonly string[], restore: readonly string[]): Promise<void> {
    return import('./archive-map').then(({ changed }) => {
      const next = changed(this.of(root), archive, restore, Date.now())
      if (next) this.put(root, next)
    })
  }
  spaceMoved(from: string, to: string) {
    const kept = this.spaces[from]
    if (!kept || from === to) return
    this.spaces = { ...without(this.spaces, from), [to]: kept }
    this.write()
  }
  forget(root: string) {
    if (!(root in this.spaces)) return
    this.spaces = without(this.spaces, root)
    this.write()
  }
  adopt(root: string, theirs: unknown, accountId: string, readOnly = false): Promise<void> {
    return import('./archive-map').then(({ fold }) => fold(this, root, theirs, accountId, readOnly))
  }
  put(root: string, map: ArchiveMap, account: string | null = null) {
    const held = this.spaces[root]
    const whose = account ?? held?.account ?? null
    if (map === held?.map && whose === held.account) return
    this.spaces = { ...this.spaces, [root]: { map, account: whose } }
    this.write()
    if (account === null) this.soon(root)
  }
  soon(root: string) {
    ;(this.pushing[root] ??= whenQuiet(() => void this.send(root), SETTLING))()
  }
  private async send(root: string) {
    const { send } = await import('./archive-map')
    await send(this, root)
  }
  private write() {
    this.keeping.write()
  }
}
