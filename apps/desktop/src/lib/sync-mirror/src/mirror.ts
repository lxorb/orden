import {
  isNumber,
  isRecord,
  isString,
  readDisk,
  type RootId,
  rootIdOf,
  type SeenRoot,
  within,
} from '../../platform/src/api'

interface Marks {
  removed?: true
  away?: true
}
export interface Tracked extends Marks {
  id: string
  version: number
  hash: string
  undecided?: true
}
export const baseVersion = (one: Tracked): number => (one.undecided ? 0 : one.version)
export interface TrackedFile extends Marks {
  hash: string
  modified: number
}
export interface Mirror extends SeenRoot {
  spaceId: string
  root: string
  cursor: number
  notes: Record<string, Tracked>
  offered: Record<string, string>
  files: Record<string, TrackedFile>
  dropped: boolean
  shared: boolean
  moving?: Moving
  untold?: Record<string, Untold>
  drives?: Record<string, RootId>
}
export interface Moving {
  id: string
  from: string
  to: string
}
export interface Untold {
  from: string
  to: string
  tries: number
  failing?: { since: number; times: number }
}
export function newMirror(spaceId: string, root: string, shared = false): Mirror {
  return { spaceId, root, cursor: 0, notes: {}, offered: {}, files: {}, dropped: false, shared }
}
export interface Stamp {
  modified: number
  len: number
}
export async function fileStamp(path: string): Promise<Stamp | null> {
  const read = await readDisk('file_stamp', { path })
  return read.kind === 'there' ? { modified: read.value.modified, len: read.value.len } : null
}
export const MIRRORS_KEY = 'orden:mirrors'
export interface Saved {
  whose: string | null
  seen: boolean
  mirrors: Record<string, Mirror>
}
export function savedRecord(saved: unknown): Saved | null {
  if (!isRecord(saved)) return null
  const held = isRecord(saved.mirrors) ? saved.mirrors : saved
  const mirrors: Record<string, Mirror> = {}
  for (const [root, one] of Object.entries(held)) {
    const mirror = readMirror(root, one)
    if (mirror) mirrors[root] = mirror
  }
  return {
    whose: typeof saved.account === 'string' ? saved.account : null,
    seen: saved.seen === true || Object.keys(mirrors).length > 0,
    mirrors,
  }
}
export function mirrorsFor(saved: unknown, accountId: string): Record<string, Mirror> {
  const record = savedRecord(saved)
  if (!record || (record.whose !== null && record.whose !== accountId)) return {}
  return record.mirrors
}
export function readMirror(root: string, value: unknown): Mirror | null {
  if (!isRecord(value) || !isString(value.spaceId)) return null
  return {
    spaceId: value.spaceId,
    root,
    cursor: typeof value.cursor === 'number' ? value.cursor : 0,
    notes: readTracked(value.notes),
    offered: readOffered(value.offered),
    files: readTrackedFiles(value.files),
    dropped: value.dropped === true,
    shared: value.shared === true,
    ...(isRecord(value.moving) && isString(value.moving.id) && isString(value.moving.from) && isString(value.moving.to)
      ? { moving: { id: value.moving.id, from: value.moving.from, to: value.moving.to } }
      : {}),
    ...readUntold(value.untold),
    ...(isString(value.rootId) ? { rootId: rootIdOf(value.rootId) } : {}),
    ...(isString(value.left) ? { left: value.left } : {}),
    ...(isRecord(value.drives) ? { drives: readOffered(value.drives) } : {}),
  }
}
const readMarks = (one: Record<string, unknown>): Marks => ({
  ...(one.removed === true ? { removed: true } : {}),
  ...(one.away === true ? { away: true } : {}),
})
export const heldBy = (mirror: Mirror): [string, Tracked | TrackedFile][] => [
  ...Object.entries(mirror.notes),
  ...Object.entries(mirror.files),
]
function heldUnder(mirror: Mirror, path: string): (Tracked | TrackedFile)[] {
  const top = within(mirror.root, path)
  return top ? heldBy(mirror).flatMap(([at, one]) => (within(top, at) === null ? [] : [one])) : []
}
export function removedHere(mirror: Mirror, path: string): boolean {
  const marked = heldUnder(mirror, path)
  for (const one of marked) one.removed = true
  return marked.length > 0
}
export function backHere(mirror: Mirror, path: string): boolean {
  const marked = heldUnder(mirror, path).filter((one) => one.removed)
  for (const one of marked) delete one.removed
  return marked.length > 0
}
export function decidedHere(mirror: Mirror, id: string, version: number): boolean {
  const one = Object.values(mirror.notes).find((note) => note.id === id && note.version === version)
  if (!one?.undecided) return false
  delete one.undecided
  return true
}
function readUntold(value: unknown): { untold?: Record<string, Untold> } {
  if (!isRecord(value)) return {}
  const out: Record<string, Untold> = {}
  for (const [id, one] of Object.entries(value)) {
    if (!isRecord(one) || !isString(one.from) || !isString(one.to)) continue
    const failing =
      isRecord(one.failing) && isNumber(one.failing.since) && isNumber(one.failing.times)
        ? { failing: { since: one.failing.since, times: one.failing.times } }
        : {}
    out[id] = { from: one.from, to: one.to, tries: isNumber(one.tries) ? one.tries : 0, ...failing }
  }
  return Object.keys(out).length ? { untold: out } : {}
}
function readTrackedFiles(value: unknown): Record<string, TrackedFile> {
  if (!isRecord(value)) return {}
  const out: Record<string, TrackedFile> = {}
  for (const [path, one] of Object.entries(value)) {
    if (!isRecord(one) || !isString(one.hash) || !isNumber(one.modified)) continue
    out[path] = { hash: one.hash, modified: one.modified, ...readMarks(one) }
  }
  return out
}
function readOffered(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  const out: Record<string, string> = {}
  for (const [path, hash] of Object.entries(value)) {
    if (isString(hash) && hash) out[path] = hash
  }
  return out
}
function readTracked(value: unknown): Record<string, Tracked> {
  if (!isRecord(value)) return {}
  const out: Record<string, Tracked> = {}
  for (const [path, one] of Object.entries(value)) {
    if (!isRecord(one) || !isString(one.id) || !isString(one.hash)) continue
    if (typeof one.version !== 'number') continue
    const undecided = one.undecided === true ? { undecided: true as const } : {}
    out[path] = { id: one.id, version: one.version, hash: one.hash, ...undecided, ...readMarks(one) }
  }
  return out
}
