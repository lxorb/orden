import { push } from '../../space-kept/src/api'
import {
  insideItsSpace,
  nameOf,
  relativeTo,
  samePath,
  within,
  isRecord,
  isString,
  recordOf,
  SharedBySpace,
  stored,
  without,
} from '../../platform/src/api'
import { renamedIn, withoutName } from './tree-order'
import { carriedKeys, type Moving, moving, rekeyed } from '../../file-ops/src/api'

export const STORAGE_KEY = 'orden:arranged'
export const MOST_ARRANGED = 200
export const MOST_NAMES = 500
const LONGEST_NAME = 255
function isName(value: unknown): value is string {
  return (
    isString(value) &&
    !!value &&
    value.length <= LONGEST_NAME &&
    !value.includes('/') &&
    !value.includes('\\') &&
    value !== '.' &&
    value !== '..' &&
    !/\p{Cc}/u.test(value)
  )
}
const isFolderKey = (key: string): boolean => key === '' || insideItsSpace(key)
function namesIn(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const one of value) {
    if (out.length >= MOST_NAMES) break
    if (isName(one) && !out.includes(one)) out.push(one)
  }
  return out
}
export function arrangedMap(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {}
  const out: Record<string, string[]> = {}
  for (const [folder, names] of Object.entries(value)) {
    if (Object.keys(out).length >= MOST_ARRANGED) break
    if (!isFolderKey(folder)) continue
    const kept = namesIn(names)
    if (kept.length) out[folder] = kept
  }
  return out
}
type Folders = Record<string, string[]>
const sameNames = (one: readonly string[], other: readonly string[] = []): boolean =>
  one.length === other.length && one.every((name, at) => name === other[at])
const sameFolders = (one: Folders, other: Folders): boolean =>
  Object.keys(one).length === Object.keys(other).length &&
  Object.entries(one).every(([key, names]) => sameNames(names, other[key]))
function withNames(folders: Folders, at: string, names: readonly string[]): Folders {
  const kept = namesIn(names)
  const full = kept.length && !(at in folders) && Object.keys(folders).length >= MOST_ARRANGED
  return full ? folders : withList(folders, at, kept)
}
const SETTLING = 700
interface Showing {
  root: string
  folder: string
  names: string[]
}
export interface Positioned {
  namesIn(root: string, folder: string): readonly string[] | null
  folders(root: string): ReadonlyMap<string, readonly string[]>
  arrange(
    root: string,
    folder: string,
    names: readonly string[],
  ): { drawn: readonly string[]; done: Promise<unknown> } | null
}
export class Arranged extends SharedBySpace<{ folders: Folders }> {
  private showing = $state.raw<Showing | null>(null)
  private positioned: Positioned | null = null
  private placings = $state(0)
  private placing = $state.raw<Record<string, readonly string[]>>({})
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      (one) => ({ folders: arrangedMap(one.folders) }),
      { folders: {} },
      {
        fold: (theirs, mine) => ({ folders: { ...theirs.folders, ...mine.folders } }),
        same: (one, other) => sameFolders(one.folders, other.folders),
      },
      { sending: SETTLING },
    )
  }
  of(root: string): Folders {
    return this.held(root).folders
  }
  placeBy(positioned: Positioned): () => void {
    this.positioned = positioned
    this.repositioned()
    return () => {
      if (this.positioned !== positioned) return
      this.positioned = null
      this.repositioned()
    }
  }
  repositioned() {
    this.placings += 1
  }
  private placed(root: string, at: string): readonly string[] | null {
    const pending = this.placing[placingKey(root, at)]
    if (pending) return pending
    const positioned = this.placings >= 0 ? this.positioned : null
    return positioned?.namesIn(root, at) ?? null
  }
  fromPlaces(root: string) {
    const positioned = this.positioned
    if (!positioned) return
    for (const [at, names] of Object.entries(this.of(root))) {
      if (positioned.namesIn(root, at) === null) positioned.arrange(root, at, names)
    }
    const placed = [...positioned.folders(root)]
    this.mine(root, ({ folders }) => ({
      folders: placed.reduce((held, [at, names]) => withNames(held, at, names), folders),
    }))
  }
  listOf(folder: string): readonly string[] {
    const root = this.root()
    if (root === null) return []
    const at = relativeTo(root, folder)
    const shown = this.showing
    if (shown && samePath(shown.root, root) && shown.folder === at) return shown.names
    return this.placed(root, at) ?? this.of(root)[at] ?? []
  }
  savedList(folder: string): readonly string[] {
    const root = this.root()
    if (root === null) return []
    const at = relativeTo(root, folder)
    return this.placed(root, at) ?? this.of(root)[at] ?? []
  }
  get dragging(): boolean {
    return this.showing !== null
  }
  show(folder: string, names: readonly string[]) {
    const root = this.root()
    if (root === null) return
    const at = relativeTo(root, folder)
    if (!isFolderKey(at)) return
    const shown = this.showing
    if (shown?.folder === at && sameNames(shown.names, names)) return
    this.showing = { root, folder: at, names: [...names] }
  }
  unshow() {
    this.showing = null
  }
  drop() {
    const shown = this.showing
    this.showing = null
    if (!shown) return
    this.write(shown.root, shown.folder, shown.names)
  }
  set(folder: string, names: readonly string[]) {
    const root = this.root()
    if (root === null) return
    const at = relativeTo(root, folder)
    if (!isFolderKey(at)) return
    this.write(root, at, [...names])
  }
  private write(root: string, at: string, names: string[]) {
    const placing = this.positioned?.arrange(root, at, names)
    if (placing) {
      const key = placingKey(root, at)
      this.placing = { ...this.placing, [key]: placing.drawn }
      const done = () => {
        if (this.placing[key] === placing.drawn) this.placing = without(this.placing, key)
        this.repositioned()
      }
      placing.done.then(done, done)
    }
    this.mine(root, ({ folders }) => ({ folders: withNames(folders, at, names) }))
  }
  moved(from: string, to: string, root = this.root(), into: string | null = root) {
    if (root === null || from === to) return
    const move = moving(from, to, root, into)
    if (!move.was) return
    if (move.across) {
      this.carry(move)
      return
    }
    const now = move.now ?? ''
    this.mine(root, ({ folders }) => ({
      folders: listing(
        rekeyed(folders, move),
        move.was,
        folderKeyOf(now) === folderKeyOf(move.was) ? nameOf(now) : null,
      ),
    }))
  }
  private carry(move: Moving) {
    let gone: Folders = {}
    this.mine(move.root, ({ folders }) => {
      const { left, went } = carriedKeys(folders, move)
      gone = went
      return { folders: listing(left, move.was, null) }
    })
    this.mine(move.there, ({ folders }) => ({
      folders: Object.entries(gone).reduce((held, [at, names]) => withNames(held, at, names), folders),
    }))
  }
  gone(path: string, root = this.root()) {
    if (root === null) return
    const at = relativeTo(root, path)
    if (!at) return
    this.mine(root, ({ folders }) => {
      const left = Object.entries(folders).filter(([folder]) => within(at, folder, root) === null)
      return { folders: listing(Object.fromEntries(left), at, null) }
    })
  }
  async adopt(root: string, theirs: unknown, accountId: string, readOnly = false): Promise<void> {
    if (this.meets(root, { folders: arrangedMap(theirs) }, accountId, readOnly)) await this.offer(root)
  }
  protected push(root: string): Promise<void> {
    const folders = this.of(root)
    return push(
      root,
      (api, token, spaceId) => api.saveArranged(token, spaceId, folders),
      () => this.landed(root, { folders }),
      (answer) => isRecord(answer) && sameFolders(folders, arrangedMap(answer.arranged)),
    )
  }
}
function listing(folders: Folders, was: string, now: string | null): Folders {
  const owner = folderKeyOf(was)
  const listed = folders[owner] ?? []
  const next = now === null ? withoutName(listed, nameOf(was)) : renamedIn(listed, nameOf(was), now)
  return next ? withList(folders, owner, next) : folders
}
const placingKey = (root: string, at: string): string => `${root}\u0000${at}`
function folderKeyOf(at: string): string {
  const cut = at.lastIndexOf('/')
  return cut < 0 ? '' : at.slice(0, cut)
}
const withList = (held: Record<string, string[]>, folder: string, names: string[]): Record<string, string[]> =>
  names.length ? { ...held, [folder]: names } : without(held, folder)
export const SORT_KEY = 'orden:sorting'
export type FormerMode =
  'name' | 'name-desc' | 'modified-desc' | 'modified-asc' | 'created-desc' | 'created-asc' | 'manual'
const FORMER_MODES: readonly FormerMode[] = [
  'name',
  'name-desc',
  'modified-desc',
  'modified-asc',
  'created-desc',
  'created-asc',
  'manual',
]
const FIRST_MODE: FormerMode = 'name'
export const isFormerMode = (value: unknown): value is FormerMode => FORMER_MODES.some((one) => one === value)

const BEFORE = 'orden:list-order'
const modeOf = (value: unknown): FormerMode => (isFormerMode(value) ? value : FIRST_MODE)
export class SpaceSorting extends SharedBySpace<{ mode: FormerMode }> {
  constructor() {
    super(
      SORT_KEY,
      (one) => ({ mode: modeOf(one.mode) }),
      { mode: FIRST_MODE },
      {
        fold: (theirs, mine, unsent) => (unsent || theirs.mode === FIRST_MODE ? mine : theirs),
        same: (one, other) => one.mode === other.mode,
      },
    )
    if (isRecord(stored(SORT_KEY))) return
    for (const [root, mode] of Object.entries(recordOf(stored(BEFORE), isFormerMode))) {
      this.alter(root, (held) => ({ ...held, mode }))
    }
  }
  formerOf(root: string): FormerMode {
    return this.held(root).mode
  }
  settle(root: string) {
    this.mine(root, () => ({ mode: 'manual' }))
  }
  adopt(root: string, theirs: unknown, accountId: string, readOnly = false) {
    if (theirs !== undefined && this.meets(root, { mode: modeOf(theirs) }, accountId, readOnly)) void this.offer(root)
  }
  protected push(root: string): Promise<void> {
    const mode = this.formerOf(root)
    return push(
      root,
      (api, token, spaceId) => api.saveSort(token, spaceId, mode),
      () => this.landed(root, { mode }),
      (answer) => isRecord(answer) && answer.sort === mode,
    )
  }
}
