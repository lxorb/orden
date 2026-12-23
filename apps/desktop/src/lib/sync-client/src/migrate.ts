import { holderOf } from '@orden/markdown/pages'
import type { Mirror, Moving, Tracked, Untold } from '../../sync-mirror/src/api'
import { holdsDocuments, UNPROVEN } from './arrived'
import type { Core } from './core'
import { deleted, kindOfName, made, moved, unsent } from './create'
import { MINE } from './docs'
import { copyPath, writeCopy } from './held'
import { readFeed } from './pass'
import { fileOfUpdates, judge, readable, seedOf, shapeOf, turn, unixLines } from './kinds'
import { folderOf, type SpaceState } from './places'
import type { Early } from './records'
import { keepLosers } from './rejoin'
import { absentFrom, judgeRoot, type SeenRoot } from '../../platform/src/api'
import { project, wrote } from './project'
import type { Change, EntryRow } from './store'
import { pullResponseOf, PULL_BATCH, type FeedItem } from '@orden/sync-core'
import * as Y from 'yjs'
import type { RootDisk } from './root-disk'
import { wordsToKeep } from './world'

export interface V1Space extends SeenRoot {
  cursor: number
  notes: Readonly<Record<string, Tracked>>
  moving?: Moving
  untold?: Readonly<Record<string, Untold>>
  drives?: Readonly<Record<string, string>>
}
const EMPTY_SV = Y.encodeStateVector(new Y.Doc())
interface Matched {
  entry: EntryRow
  item: FeedItem
  file: string
  tracked: Tracked | undefined
}
export async function firstPass(
  core: Core,
  space: SpaceState,
  v1: V1Space | null,
  carried: ReadonlyMap<string, string> = new Map(),
  done: readonly Change[] = [],
): Promise<boolean> {
  const life = core.life
  const alive = () => core.life === life
  const world = core.world
  const full = (path: string) => world.join(space.row.root, path)
  const byPerson = (path: string) =>
    !!v1?.notes[path]?.removed ||
    [...(core.early.get(space.id)?.keys() ?? [])].some((one) => `${space.key(path)}/`.startsWith(`${space.key(one)}/`))
  const listing = async (disk: RootDisk) => {
    const listed = await disk.list()
    if (listed === null) return null
    const everything = [...listed]
    const shown = new Set(listed.map((one) => space.key(one.path)))
    for (const path of Object.keys(v1?.notes ?? {})) {
      if (shown.has(space.key(path))) continue
      const seen = await disk.look(full(path))
      if (seen.kind === 'unread') return null
      if (seen.kind === 'text') {
        everything.push({ path, dir: false })
        shown.add(space.key(path))
      }
    }
    return { everything, shown }
  }
  const lookNow = async () => {
    const look = await space.disk.lookedAt(listing)
    if (!look || !alive()) return null
    const tracked = Object.keys(v1?.notes ?? {}).filter((path) => !byPerson(path))
    const found = tracked.filter((path) => look.seen.shown.has(space.key(path)))
    const holding = holdsDocuments(look.seen.everything.flatMap((one) => (one.dir ? [] : [one.path])))
    const mark = judgeRoot(space.row.root, v1 ?? {}, look.now, tracked.length, found.length, holding)
    return mark && { ...look.seen, mark }
  }
  if (!(await lookNow())) return false
  if ((await world.account.ask('prepare', {}, space.id)) === null || !alive()) return false
  space.row.cursor = 0
  const items = new Map<string, FeedItem>()
  if (!(await readFeed(core, space, alive, (item) => items.set(item.id, item)))) return false
  const look = await lookNow()
  if (!look) return false
  const { everything, mark } = look
  const { replaced } = mark
  const seenRoot = core.rootSeen(space, mark)
  const notes = new Set(everything.filter((one) => !one.dir).map((one) => space.key(one.path)))
  const mine = everything.filter((one) => {
    const holder = one.dir ? null : holderOf(one.path)
    return holder === null || !notes.has(space.key(holder))
  })
  const wanted = space.paths()
  const changes: Change[] = []
  const matched: Matched[] = []
  const claimed = new Set<string>()
  const untold = Object.entries(v1?.untold ?? {}).filter(([id, one]) => v1?.notes[one.from]?.id === id)
  const left = new Set(untold.map(([, one]) => one.from))
  const away = new Set(untold.map(([id]) => id))
  const byTracked = (path: string): EntryRow | null => {
    const tracked = left.has(path) ? undefined : v1?.notes[path]
    const entry = tracked ? space.entries.get(tracked.id) : undefined
    return entry && !entry.deleted && !claimed.has(entry.id) ? entry : null
  }
  const deletedUnseen = async (path: string): Promise<EntryRow | null> => {
    const tracked = left.has(path) ? undefined : v1?.notes[path]
    const entry = tracked ? space.entries.get(tracked.id) : undefined
    if (!tracked || !entry?.deleted || claimed.has(entry.id)) return null
    const seen = await space.disk.look(full(path))
    return seen.kind === 'text' && (await hashesOf(core, seen.text)).includes(tracked.hash) ? entry : null
  }
  const byPlace = (path: string, folder: boolean): EntryRow | null => {
    const key = space.key(path)
    for (const [id, at] of wanted) {
      if (claimed.has(id) || away.has(id) || space.key(at) !== key) continue
      const entry = space.entries.get(id)
      if (entry && (entry.kind === 'folder') === folder) return entry
    }
    return null
  }
  const match = async (entry: EntryRow, file: string, tracked: Tracked | undefined) => {
    changes.push(...(await wrote(core, entry, file)))
    const item = items.get(entry.id)
    if (item && shapeOf(entry.kind)) matched.push({ entry, item, file, tracked })
  }
  const another = async (entry: EntryRow, path: string): Promise<boolean> => {
    if (shapeOf(entry.kind) || !entry.file_key || !world.blobs || v1?.notes[path]) return false
    const bytes = await space.disk.readBytes(full(path))
    return bytes !== null && (await world.blobs.hash(bytes)) !== entry.file_key
  }
  const strays: { path: string; dir: boolean }[] = []
  const apart: { entry: EntryRow; path: string }[] = []
  for (const listed of mine) {
    const gone = listed.dir ? null : await deletedUnseen(listed.path)
    if (gone) {
      claimed.add(gone.id)
      gone.local_path = listed.path
      changes.push(...core.entryChanges([gone]))
      continue
    }
    const entry = listed.dir ? byPlace(listed.path, true) : (byTracked(listed.path) ?? byPlace(listed.path, false))
    if (!entry) {
      strays.push(listed)
      continue
    }
    if (!listed.dir && (await another(entry, listed.path))) {
      apart.push({ entry, path: listed.path })
      continue
    }
    claimed.add(entry.id)
    entry.local_path = listed.path
    if (!listed.dir && shapeOf(entry.kind)) entry.written_hash = UNPROVEN
    changes.push(...core.entryChanges([entry]))
    if (listed.dir || !shapeOf(entry.kind)) continue
    const seen = await space.disk.look(full(listed.path))
    if (seen.kind === 'text') await match(entry, unixLines(seen.text), v1?.notes[listed.path])
  }
  const idOf = (path: string): { id?: string } => {
    const id = carried.get(space.key(path))
    return id !== undefined && !core.entry(id) && !claimed.has(id) ? { id } : {}
  }
  const depth = (path: string) => path.split('/').length
  for (const stray of strays.filter((one) => one.dir).sort((a, b) => depth(a.path) - depth(b.path))) {
    if (space.folderAt(stray.path) !== undefined) continue
    const folder = { path: stray.path, folder: true, ...idOf(stray.path) }
    changes.push(...(await made(core, space, folder)).changes)
  }
  const vacated = new Set<string>()
  const renamed = await renamedHere(core, space, v1, strays, claimed)
  for (const { entry, from, path, file, tracked } of renamed) {
    claimed.add(entry.id)
    if (entry.parent !== null) vacated.add(entry.parent)
    entry.local_path = replaced ? path : from
    changes.push(...(replaced ? core.entryChanges([entry]) : moved(core, space, from, path)))
    await match(entry, file, tracked)
  }
  const missing = Object.entries(v1?.notes ?? {}).flatMap(([path, { id }]) => {
    const entry = space.entries.get(id)
    return entry && !entry.deleted && !claimed.has(id) ? [{ path, entry }] : []
  })
  const missed = {
    lost: missing.filter(({ path }) => !byPerson(path)).length,
    of: Object.keys(v1?.notes ?? {}).filter((path) => !byPerson(path)).length,
  }
  const absent = Object.keys(v1?.drives ?? {}).length ? null : absentFrom(v1?.rootId, mark.rootId, missed)
  const needs: Matched[] = []
  const copies: { id: string; hash: string }[] = []
  for (const one of matched) {
    const digest = await world.digest(one.file)
    const seeds = one.item.epochBase === digest && (one.tracked === undefined || one.tracked.hash === digest)
    if (seeds) {
      seed(core, space, one, changes)
    } else if (one.tracked?.hash !== digest) {
      needs.push(one)
      copies.push({ id: one.entry.id, hash: digest })
    }
  }
  const older = replaced && copies.length ? await world.said?.(copies) : undefined
  if (older === null) return false
  const unknown = needs.filter((one) => !older?.has(one.entry.id))
  const reconciled = await pullWhole(core, space, unknown, alive, async (one, update, seq) => {
    if (replaced && one.tracked) one.tracked = { ...one.tracked, hash: '' }
    changes.push(...(await reconcile(core, space, one, update, seq)))
  })
  if (!reconciled) return false
  for (const { path, entry } of missing) {
    const by = byPerson(path) ? 'person' : absent
    if (!v1 || !by) continue
    if (entry.parent !== null) vacated.add(entry.parent)
    changes.push(...deleted(core, space, entry.id, v1.cursor, by))
  }
  for (const id of vacated) {
    const folder = space.entries.get(id)
    const by = byPerson(wanted.get(id) ?? '') ? 'person' : absent
    if (!v1 || !by || folder?.kind !== 'folder' || claimed.has(id) || !space.isLive(id)) continue
    const shown = space.shown()
    if ([...shown.entries.values()].some((one) => one.parent === id && !one.deleted)) continue
    changes.push(...deleted(core, space, id, v1.cursor, by))
    if (folder.parent !== null) vacated.add(folder.parent)
  }
  for (const stray of strays) {
    if (stray.dir || renamed.some((one) => one.path === stray.path)) continue
    const document = !!shapeOf(kindOfName(stray.path))
    if (!document && !world.blobs) continue
    const kept = document ? await wordsToKeep(space.disk, full(stray.path)) : {}
    if (kept === null) continue
    const madeHere = await made(core, space, {
      path: stray.path,
      folder: false,
      ...idOf(stray.path),
      ...(kept.text === undefined ? {} : { text: unixLines(kept.text) }),
    })
    changes.push(...madeHere.changes)
  }
  for (const { entry, path } of apart) {
    const copy = await copyPath(core, space, entry.name, folderOf(path))
    await space.disk.move(full(path), full(copy), 'file')
    changes.push(...(await made(core, space, { path: copy, folder: false })).changes)
  }
  for (const asked = new Set<string>(); ;) {
    if (!alive()) return false
    const early = [...(core.early.get(space.id) ?? [])].filter(([path]) => !asked.has(path))
    if (!early.length) break
    for (const [path] of early) asked.add(path)
    const deleted = await deletedEarly(core, space, items, early, alive)
    if (!deleted) return false
    changes.push(...deleted)
  }
  if (!(await space.disk.here())) return false
  await core.commit([...changes, ...seenRoot, ...done, ...core.firstDone(space.id)])
  return true
}
async function pullWhole<T extends { entry: EntryRow; item: FeedItem }>(
  core: Core,
  space: SpaceState,
  needs: readonly T[],
  alive: () => boolean,
  each: (one: T, update: Uint8Array, seq: number) => Promise<void>,
): Promise<boolean> {
  for (let at = 0; at < needs.length; at += PULL_BATCH) {
    let batch = needs.slice(at, at + PULL_BATCH)
    while (batch.length) {
      const reply = await core.world.account.ask(
        'pull',
        {
          docs: batch.map((one) => ({
            id: one.entry.id,
            epoch: one.item.epoch ?? 1,
            sv: EMPTY_SV,
          })),
          part: true,
        },
        space.id,
      )
      if (!alive() || reply === null) return false
      const answered = new Map((pullResponseOf(reply)?.docs ?? []).map((doc) => [doc.id, doc]))
      for (const one of batch) {
        const whole = answered.get(one.entry.id)
        if (whole && 'update' in whole) await each(one, whole.update, whole.seq)
      }
      const left = batch.filter((one) => !answered.has(one.entry.id))
      if (left.length === batch.length) return false
      batch = left
    }
  }
  return true
}
async function deletedEarly(
  core: Core,
  space: SpaceState,
  items: ReadonlyMap<string, FeedItem>,
  early: readonly (readonly [string, Early])[],
  alive: () => boolean,
): Promise<Change[] | null> {
  const changes: Change[] = []
  const found: { entry: EntryRow; item: FeedItem; hash: string }[] = []
  for (const [path, { hash, id }] of early) {
    const entry = space.entries.get(id ?? space.wantedAt(path)[0] ?? '')
    const item = entry && items.get(entry.id)
    if (!entry || !item || entry.deleted || entry.kind === 'folder') continue
    if ((await space.disk.look(core.world.join(space.row.root, path))).kind !== 'gone') continue
    entry.local_path = ''
    found.push({ entry, item, hash })
  }
  const seen = new Map(found.map((one) => [one.entry.id, one.hash !== '' && one.hash === one.item.hash]))
  const documents = found.filter((one) => shapeOf(one.entry.kind))
  const pulled = await pullWhole(core, space, documents, alive, async (one, update) => {
    const words = fileOfUpdates(shapeOf(one.entry.kind) ?? 'words', update)
    seen.set(one.entry.id, one.hash === (await core.world.digest(unixLines(words))))
  })
  if (!pulled) return null
  for (const { entry, item } of found) {
    unsent(space, entry.id, changes)
    const saw = seen.get(entry.id) ? item.seq : 0
    changes.push(...core.entryChanges([entry]), ...deleted(core, space, entry.id, saw, 'person'))
  }
  return changes
}
interface Renamed {
  entry: EntryRow
  from: string
  path: string
  file: string
  tracked: Tracked
}
async function renamedHere(
  core: Core,
  space: SpaceState,
  v1: V1Space | null,
  strays: readonly { path: string; dir: boolean }[],
  claimed: ReadonlySet<string>,
): Promise<Renamed[]> {
  const left = new Map<string, Tracked[]>()
  for (const tracked of Object.values(v1?.notes ?? {})) {
    const entry = space.entries.get(tracked.id)
    if (!entry || entry.deleted || claimed.has(entry.id) || !shapeOf(entry.kind)) continue
    const gathered = left.get(tracked.hash)
    if (gathered) gathered.push(tracked)
    else left.set(tracked.hash, [tracked])
  }
  if (!left.size) return []
  const loose: { path: string; file: string; hashes: string[] }[] = []
  for (const stray of strays) {
    if (stray.dir || !shapeOf(kindOfName(stray.path))) continue
    const seen = await space.disk.look(core.world.join(space.row.root, stray.path))
    if (seen.kind !== 'text') continue
    loose.push({ path: stray.path, file: unixLines(seen.text), hashes: await hashesOf(core, seen.text) })
  }
  const out: Renamed[] = []
  for (const [id, untold] of Object.entries(v1?.untold ?? {})) {
    const tracked = v1?.notes[untold.from]
    const entry = space.entries.get(id)
    const from = entry && space.paths().get(id)
    const one = loose.find((stray) => space.key(stray.path) === space.key(untold.to))
    if (tracked?.id !== id || !entry || entry.deleted || claimed.has(id) || !one) continue
    if (from === undefined || !shapeOf(entry.kind)) continue
    out.push({ entry, from, path: one.path, file: one.file, tracked })
    loose.splice(loose.indexOf(one), 1)
  }
  for (const one of loose) {
    const known = [...new Set(one.hashes.flatMap((hash) => left.get(hash) ?? []))].filter(
      (tracked) => !out.some((done) => done.entry.id === tracked.id),
    )
    const twins = loose.filter((other) => other.hashes.some((hash) => one.hashes.includes(hash)))
    const tracked = known.length === 1 && twins.length === 1 ? known[0] : undefined
    const entry = tracked && space.entries.get(tracked.id)
    const from = entry && space.paths().get(entry.id)
    if (tracked && entry && from !== undefined) {
      out.push({ entry, from, path: one.path, file: one.file, tracked })
    }
  }
  return out
}
async function hashesOf(core: Core, text: string): Promise<string[]> {
  const plain = unixLines(text)
  const hashes = [await core.world.digest(text)]
  if (plain !== text) hashes.push(await core.world.digest(plain))
  return hashes
}
function seed(core: Core, space: SpaceState, one: Matched, changes: Change[]) {
  const shape = shapeOf(one.entry.kind) ?? 'words'
  const epoch = one.item.epoch ?? 1
  const doc = core.made(one.entry.id, shape, epoch, seedOf(shape, one.entry.id, epoch, one.file), one.file ? 1 : 0)
  core.wanted(space.id).set(one.entry.id, { docSeq: one.item.docSeq ?? 0, epoch })
  changes.push(...core.docChanges(doc))
}
async function reconcile(
  core: Core,
  space: SpaceState,
  one: Matched,
  update: Uint8Array,
  seq: number,
): Promise<Change[]> {
  const shape = shapeOf(one.entry.kind) ?? 'words'
  const epoch = one.item.epoch ?? 1
  const remote = fileOfUpdates(shape, update)
  const local = one.file
  const doc = core.made(one.entry.id, shape, epoch, update, seq)
  doc.pulled = one.item.docSeq ?? 0
  core.wanted(space.id).delete(one.entry.id)
  const changes: Change[] = []
  const take = (to: string) => {
    doc.write((live) => turn(shape, live, remote, to, MINE))
    doc.flush()
  }
  const remoteDigest = await core.world.digest(remote)
  if (local === remote) {
    // Nothing to do: the two agree.
  } else if (!readable(shape, local)) {
    // A plane another program cut short or left with conflict markers is no edit of it:
    // the account's stands, as v1's own merge has it, and the file is kept as a version
    // before it is written (`project`).
  } else if (one.tracked?.hash === remoteDigest) {
    take(local)
  } else {
    const ancestor = one.tracked?.hash ? ((await core.world.ancestor?.(one.entry.id, one.tracked.hash)) ?? null) : null
    if (ancestor !== null) {
      const times = { local: core.world.now(), remote: 0 }
      const judged = judge(shape, ancestor, local, remote, times)
      if (judged.resolution === null) {
        changes.push(...core.holdChanges(doc, { t: 'file', base: ancestor, local }, null))
      } else {
        changes.push(...keepLosers(core, space, one.entry.id, judged.lost, local, remote))
        take(judged.resolution)
      }
    } else if (local.includes(remote)) {
      take(local)
    } else if (!one.tracked && !remote.includes(local)) {
      const path = await writeCopy(core, space, one.entry.name, folderOf(one.entry.local_path), local)
      changes.push(...(await made(core, space, { path, folder: false, text: local })).changes)
    } else if (!remote.includes(local)) {
      changes.push(...core.holdChanges(doc, { t: 'file', base: remote, local }, null))
    }
  }
  changes.push(...core.docChanges(doc), ...(await wrote(core, one.entry, local)))
  if (!core.isHeld(one.entry.id)) changes.push(...(await project(core, space, one.entry, doc)))
  return changes
}
interface V1Note {
  id: string
  path: string
  version: number
  hash: string
  seq: number
  deleted: boolean
}
export interface V1Listing {
  cursor: number
  notes: readonly V1Note[]
}
const UNSURE = 0
export async function mirrorsFrom(
  core: Core,
  listings: ReadonlyMap<string, V1Listing> | null,
  done: (space: string) => boolean = () => true,
): Promise<Record<string, Mirror>> {
  const out: Record<string, Mirror> = {}
  for (const space of core.spaces.values()) {
    if (!done(space.id)) continue
    const listing = listings?.get(space.id)
    const { cursor, notes } = listing
      ? await proven(core, space, listing)
      : { cursor: 0, notes: await confirmed(core, space) }
    out[space.row.root] = {
      spaceId: space.id,
      root: space.row.root,
      cursor,
      notes,
      offered: {},
      files: {},
      dropped: false,
      shared: space.row.role !== null && space.row.role !== 'owner',
      ...(space.rootId ? { rootId: space.rootId } : {}),
      ...(space.left ? { left: space.left } : {}),
    }
  }
  return out
}
export async function mirrorsAsSent(
  core: Core,
  done: (space: string) => boolean = () => true,
): Promise<Record<string, Mirror>> {
  const found = await mirrorsFrom(core, null, done)
  for (const mirror of Object.values(found)) {
    const space = core.spaces.get(mirror.spaceId)
    if (!space) continue
    const pathOf = (id: string): string => {
      const names: string[] = []
      for (let at = space.entries.get(id); at; at = at.parent === null ? undefined : space.entries.get(at.parent)) {
        names.unshift(at.name)
      }
      return names.join('/')
    }
    mirror.notes = Object.fromEntries(Object.values(mirror.notes).map((one) => [pathOf(one.id), one]))
  }
  return found
}
async function confirmed(core: Core, space: SpaceState): Promise<Record<string, Tracked>> {
  const notes: Record<string, Tracked> = {}
  for (const entry of space.entries.values()) {
    if (entry.deleted || !entry.local_path || entry.seq === null || !shapeOf(entry.kind)) continue
    const doc = entry.written_hash === UNPROVEN ? null : await core.doc(entry.id)
    if (!doc) continue
    notes[entry.local_path] = {
      id: entry.id,
      version: UNSURE,
      hash: core.isHeld(entry.id) ? '' : await core.world.digest(doc.confirmedText()),
    }
  }
  return notes
}
async function proven(
  core: Core,
  space: SpaceState,
  listing: V1Listing,
): Promise<{ cursor: number; notes: Record<string, Tracked> }> {
  const notes: Record<string, Tracked> = {}
  let cursor = listing.cursor
  for (const remote of listing.notes) {
    if (remote.deleted) continue
    const tracked = await provenOne(core, space, remote)
    if (tracked) notes[remote.path] = tracked
    if (tracked?.version !== remote.version) cursor = Math.min(cursor, remote.seq - 1)
  }
  return { cursor: Math.max(0, cursor), notes }
}
async function provenOne(core: Core, space: SpaceState, remote: V1Note): Promise<Tracked | null> {
  const entry = space.entries.get(remote.id)
  if (!entry || entry.deleted || entry.local_path !== remote.path || !shapeOf(entry.kind)) {
    return null
  }
  if (entry.written_hash === UNPROVEN) return null
  const doc = await core.doc(entry.id)
  const seen = await space.disk.look(core.world.join(space.row.root, entry.local_path))
  if (!doc || seen.kind !== 'text') return null
  const read = seen.text
  if (core.isHeld(entry.id)) return { id: entry.id, version: UNSURE, hash: '' }
  const agreed = await core.world.digest(doc.confirmedText())
  if (agreed === remote.hash || (await hashesOf(core, read)).includes(remote.hash)) {
    return { id: entry.id, version: remote.version, hash: remote.hash }
  }
  return { id: entry.id, version: UNSURE, hash: agreed }
}
