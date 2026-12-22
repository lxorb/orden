import {
  insideItsSpace,
  relativeTo,
  within,
  isNumber,
  isRecord,
  type Folded,
  spacesOf,
  KeptBySpace,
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
export class Archive extends KeptBySpace<Held> {
  private live = new WeakMap<ArchiveMap, ReadonlySet<string>>()
  constructor(private readonly root: () => string | null) {
    const read = (saved: unknown) => spacesOf(saved, (one) => ({ map: archiveMap(one.map) }))
    super(STORAGE_KEY, read, { map: {}, account: null }, { sending: SETTLING })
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
      void this.change(root, [], taken)
      if (went.length) void this.change(move.there, went, [])
    } else {
      void this.change(root, went, taken)
    }
  }
  change(root: string, archive: readonly string[], restore: readonly string[]): Promise<void> {
    return import('./archive-map').then(({ changed }) => {
      const now = Date.now()
      const altered = this.alter(root, (held) => ({
        ...held,
        map: changed(held.map, archive, restore, now) ?? held.map,
      }))
      if (altered) this.soon(root)
    })
  }
  adopt(root: string, theirs: unknown, account: string, readOnly = false): Promise<void> {
    return import('./archive-map').then(({ merged, sameMap }) => {
      const map = archiveMap(theirs)
      const now = Date.now()
      this.alter(root, (held) => ({ ...held, map: readOnly ? map : merged(map, held.map, now), account }))
      if (!sameMap(this.of(root), map)) this.soon(root)
    })
  }
  protected async push(root: string) {
    const { trimmed } = await import('./archive-map')
    const { push } = await import('./pushing')
    await push(root, (api, token, spaceId) => api.saveArchived(token, spaceId, trimmed(this.of(root), Date.now())))
  }
}
