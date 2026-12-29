import { ASIDE, isUntouchedWelcome } from '@orden/contracts'
import { holderOf } from '@orden/markdown/pages'
import type { LeftNote, LeftSpace } from '../../sync-left/src/api'
import { hashesOf, holdsDocuments, proofIn, UNPROVEN } from './arrived'
import type { Core } from './core'
import { deleted, kindOfName, made, moved } from './create'
import { doneEarly, type Early, type EarlyOf, placesAfter, pullWhole, told } from './early'
import { copyPath } from './held'
import { readFeed } from './pass'
import { fileOfUpdates, holdsDocument, Said, seedOf, shapeOf, unixLines } from './kinds'
import { folderOf, type SpaceState } from './places'
import { merges } from './rejoin'
import { absentFrom, CHOSEN_ROOT, isRoot, judgeRoot, missedBy, rootBy, sayRoot } from '../../platform/src/api'
import { wrote } from './project'
import type { EntryRow } from './store'
import type { FeedItem } from '@orden/sync-core'
import type { Looks } from './root-disk'
import { Turn, unlessOver } from './turn'
import { type InList, wordsToKeep } from './world'

export type LeftKnown = Omit<LeftSpace, 'spaceId' | 'root' | 'shared'> & {
  readonly elsewhere?: ReadonlySet<string>
}
export type First = boolean | 'stranger' | 'away'
interface Matched {
  entry: EntryRow
  item: FeedItem
  file: string
  tracked: LeftNote | undefined
}
export async function firstPass(
  core: Core,
  { id }: SpaceState,
  record: LeftKnown | null,
  carried: ReadonlyMap<string, string> = new Map(),
  earlyOf: EarlyOf = () => Promise.resolve(null),
): Promise<First> {
  const { life } = core
  const ids = new Map(carried)
  for (;;) {
    const space = core.spaces.get(id)
    if (!space) return false
    const row = await earlyOf()
    const stands = async () => (await earlyOf())?.at === row?.at
    const passed = await unlessOver(attempt(core, space, record, ids, row?.value ?? {}, stands), false)
    if (core.life !== life) return passed === true
    if (passed !== 'again' && (passed === true || (await stands()))) return passed
  }
}
async function attempt(
  core: Core,
  space: SpaceState,
  record: LeftKnown | null,
  carried: Map<string, string>,
  early: Early,
  stands: () => Promise<boolean>,
): Promise<First | 'again'> {
  const { world } = core
  const standing = async () => (await stands()) && core.spaces.get(space.id) === space
  let turn = new Turn(core, space, standing)
  const full = (path: string) => world.join(space.row.root, path)
  const nowAt = placesAfter(early, (path) => space.key(path))
  const byPerson = (path: string) => !!record?.notes[path]?.removed || nowAt(path) === null
  const touched = (path: string) => byPerson(path) || nowAt(path) !== undefined
  const listing = async (disk: Looks) => {
    const listed = await disk.list()
    if (listed === null) return null
    const everything = [...listed]
    const shown = new Set(listed.map((one) => space.key(one.path)))
    for (const path of Object.keys(record?.notes ?? {})) {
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
    const look = await space.disk.lookedAt(async (disk, now) => {
      const seen = await listing(disk)
      if (!seen) return null
      const tracked = Object.entries(record?.notes ?? {}).filter(([path]) => !touched(path))
      const ids = new Set([...carried].flatMap(([key, id]) => (seen.shown.has(key) ? [id] : [])))
      const found = tracked.filter(([path, { id }]) => seen.shown.has(space.key(path)) || ids.has(id))
      const holding = holdsDocuments(seen.everything.flatMap((one) => (one.dir ? [] : [one.path])))
      const hashes = new Set(tracked.flatMap(([, { hash }]) => (record?.elsewhere?.has(hash) ? [] : [hash])))
      const said = await rootBy(
        (proof) =>
          judgeRoot(
            space.rootId === CHOSEN_ROOT ? space : (record ?? {}),
            now,
            tracked.length,
            found.length,
            holding,
            proof,
          ),
        () => proofIn(core, space, disk, hashes),
      )
      return { ...seen, said }
    })
    if (!look) return null
    await turn.stillStands()
    const mark = sayRoot(space.row.root, look.seen.said)
    return isRoot(mark) ? { ...look.seen, mark } : mark
  }
  const first = await lookNow()
  if (first === 'stranger' || first === 'away') return first
  if (first === null || typeof first === 'string') return false
  await turn.ask('prepare', {}, () => true)
  for (const { id, seq, kind, local_path } of space.entries.values()) {
    if (seq === null && kind !== 'folder' && local_path) carried.set(space.key(local_path), id)
  }
  core.startOver(space.id)
  space = core.spaces.get(space.id) ?? space
  turn = new Turn(core, space, standing)
  await core.commit()
  const items = new Map<string, FeedItem>()
  const heard = (item: FeedItem) => items.set(item.id, item)
  await readFeed(turn, heard)
  const look = await lookNow()
  if (look === null || typeof look === 'string') return false
  const { everything, mark } = look
  const { replaced } = mark
  core.rootSeen(space, mark)
  const notes = new Set(everything.filter((one) => !one.dir).map((one) => space.key(one.path)))
  const mine = everything.filter((one) => {
    const holder = one.dir ? null : holderOf(one.path)
    return holder === null || !notes.has(space.key(holder))
  })
  const acts = await doneEarly(turn, early, items, (path) => record?.notes[path]?.hash)
  if (acts.size && space.outbox.length) return 'again'
  told(core, space, items, acts)
  const wanted = space.paths()
  const matched: Matched[] = []
  const claimed = new Set([...acts].flatMap(([id, { to }]) => (to === null ? [id] : [])))
  const untold = Object.entries(record?.untold ?? {}).filter(([id, one]) => record?.notes[one.from]?.id === id)
  const left = new Set(untold.map(([, one]) => one.from))
  const away = new Set(untold.map(([id]) => id))
  const baseOf = (id: string): LeftNote | undefined => {
    const hash = acts.get(id)?.base
    return hash ? { id, version: UNSURE, hash } : undefined
  }
  const byTracked = (path: string): EntryRow | null => {
    const tracked = left.has(path) ? undefined : record?.notes[path]
    const entry = tracked ? space.entries.get(tracked.id) : undefined
    return entry && !entry.deleted && !claimed.has(entry.id) && !baseOf(entry.id) ? entry : null
  }
  const deletedUnseen = async (path: string): Promise<EntryRow | null> => {
    const tracked = left.has(path) ? undefined : record?.notes[path]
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
  const match = async (entry: EntryRow, file: string, tracked: LeftNote | undefined) => {
    await wrote(core, space, entry, file)
    const item = items.get(entry.id)
    if (item && shapeOf(entry.kind)) matched.push({ entry, item, file, tracked })
  }
  const another = async (entry: EntryRow, path: string): Promise<boolean> => {
    if (shapeOf(entry.kind) || !entry.file_key || !world.blobs || record?.notes[path]) return false
    const bytes = await space.disk.readBytes(full(path))
    return bytes !== null && (await world.blobs.hash(bytes)) !== entry.file_key
  }
  const strays: InList[] = []
  const apart: { entry: EntryRow; path: string }[] = []
  for (const listed of mine) {
    const gone = listed.dir ? null : await deletedUnseen(listed.path)
    const entry = listed.dir ? byPlace(listed.path, true) : (byTracked(listed.path) ?? byPlace(listed.path, false))
    const beside = !gone && !listed.dir && entry !== null && (await another(entry, listed.path))
    if (space.heldAt(listed.path)) continue
    if (gone) {
      claimed.add(gone.id)
      space.put(gone, { local_path: listed.path })
      continue
    }
    if (!entry) {
      strays.push(listed)
      continue
    }
    if (beside) {
      apart.push({ entry, path: listed.path })
      continue
    }
    claimed.add(entry.id)
    const document = !listed.dir && !!shapeOf(entry.kind)
    space.put(entry, { local_path: listed.path, ...(document ? { written_hash: UNPROVEN } : {}) })
    if (!document) continue
    const seen = await space.disk.look(full(listed.path))
    if (seen.kind === 'text') await match(entry, unixLines(seen.text), baseOf(entry.id) ?? record?.notes[listed.path])
  }
  const idOf = (path: string): { id?: string } => {
    const id = carried.get(space.key(path))
    return id !== undefined && !core.entry(id) && !claimed.has(id) ? { id } : {}
  }
  const depth = (path: string) => path.split('/').length
  for (const stray of strays.filter((one) => one.dir).sort((a, b) => depth(a.path) - depth(b.path))) {
    const own = idOf(stray.path)
    if (space.folderAt(stray.path) !== undefined || (!own.id && space.leavesOut(stray.path))) continue
    await made(core, space, { path: stray.path, folder: true, ...own })
  }
  const vacated = new Set<string>()
  const unknown = [...mine.filter((one) => one.dir), ...strays].flatMap((one) => (one.unlisted ? [one.path] : []))
  const renamed = await renamedHere(core, space, record, strays, claimed, unknown)
  for (const { entry, from, path, file, tracked } of renamed) {
    claimed.add(entry.id)
    if (entry.parent !== null) vacated.add(entry.parent)
    space.put(entry, { local_path: replaced ? path : from })
    if (!replaced) moved(core, space, from, path)
    await match(entry, file, tracked)
  }
  const missing = Object.entries(record?.notes ?? {}).flatMap(([path, { id }]) => {
    const entry = space.entries.get(id)
    return entry && !entry.deleted && !claimed.has(id) ? [{ path, entry }] : []
  })
  const missed = missedBy(
    missing.filter(({ path }) => !touched(path)).length,
    Object.keys(record?.notes ?? {}).filter((path) => !touched(path)).length,
    unknown,
  )
  const absent =
    replaced || Object.keys(record?.drives ?? {}).length ? null : absentFrom(record?.rootId, mark.rootId, missed)
  const unshown = new Map<string, Promise<ReadonlySet<string> | null>>()
  const wordsUnshown = async (folder: string) => {
    const files = await space.disk.unshown(folder)
    const words = new Set<string>()
    for (const { path, hidden } of files ?? []) {
      const seen = hidden || holdsDocument(kindOfName(path)) ? await space.disk.look(full(path)) : null
      if (seen?.kind === 'text') for (const hash of await hashesOf(core, seen.text)) words.add(hash)
    }
    return files && words
  }
  const setAside = async (path: string, hash = ''): Promise<boolean> => {
    const folder = folderOf(path)
    const words = unshown.get(folder) ?? wordsUnshown(folder)
    unshown.set(folder, words)
    return (await words)?.has(hash) ?? true
  }
  const needs: Matched[] = []
  const copies: { id: string; hash: string }[] = []
  for (const one of matched) {
    const digest = await world.digest(one.file)
    const seeds = one.item.epochBase === digest && (one.tracked === undefined || one.tracked.hash === digest)
    if (seeds) {
      seed(core, space, one)
    } else if (one.tracked?.hash !== digest) {
      needs.push(one)
      copies.push({ id: one.entry.id, hash: digest })
    }
  }
  const older = replaced && copies.length ? await world.said?.(copies) : undefined
  if (older === null) return false
  const newer = needs.filter((one) => !older?.has(one.entry.id))
  await pullWhole(turn, newer, async (one, update, seq) => {
    if (replaced && one.tracked) one.tracked = { ...one.tracked, hash: '' }
    await reconcile(core, space, one, update, seq)
  })
  for (const { path, entry } of missing) {
    const by = byPerson(path) ? 'person' : absent
    if (!record || !by || (by !== 'person' && (await setAside(path, record.notes[path]?.hash)))) continue
    if (entry.parent !== null) vacated.add(entry.parent)
    deleted(core, space, entry.id, record.cursor, by)
  }
  for (const id of vacated) {
    const folder = space.entries.get(id)
    const by = byPerson(wanted.get(id) ?? '') ? 'person' : absent
    if (!record || !by || folder?.kind !== 'folder' || claimed.has(id) || !space.isLive(id)) continue
    const shown = space.shown()
    if ([...shown.entries.values()].some((one) => one.parent === id && !one.deleted)) continue
    deleted(core, space, id, record.cursor, by)
    if (folder.parent !== null) vacated.add(folder.parent)
  }
  for (const stray of strays) {
    if (stray.dir || stray.unlisted || space.heldAt(stray.path)) continue
    if (renamed.some((one) => one.path === stray.path)) continue
    const own = idOf(stray.path)
    if (!own.id && space.leavesOut(stray.path)) continue
    const document = !!shapeOf(kindOfName(stray.path))
    if (!document && !world.blobs) continue
    const kept = document ? await wordsToKeep(space.disk, full(stray.path)) : {}
    if (kept === null) continue
    await made(core, space, {
      path: stray.path,
      folder: false,
      ...own,
      ...(kept.text === undefined ? {} : { text: unixLines(kept.text) }),
    })
  }
  for (const { entry, path } of apart) {
    const copy = await copyPath(core, space, entry.name, folderOf(path))
    await space.changes(entry.id, { t: 'move', from: path, to: copy }, (disk) =>
      disk.move(full(path), full(copy), 'file'),
    )
    await made(core, space, { path: copy, folder: false })
  }
  if (!(await space.disk.here())) return false
  await turn.stillStands()
  core.firstDone(space.id)
  await core.commit()
  return true
}
interface Renamed {
  entry: EntryRow
  from: string
  path: string
  file: string
  tracked: LeftNote
}
async function renamedHere(
  core: Core,
  space: SpaceState,
  record: LeftKnown | null,
  strays: readonly InList[],
  claimed: ReadonlySet<string>,
  unknown: string[],
): Promise<Renamed[]> {
  const left = new Map<string, LeftNote[]>()
  for (const tracked of Object.values(record?.notes ?? {})) {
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
    const seen = await space.disk.look(space.full(stray.path))
    if (seen.kind !== 'text') {
      unknown.push(stray.path)
      continue
    }
    loose.push({ path: stray.path, file: unixLines(seen.text), hashes: await hashesOf(core, seen.text) })
  }
  const out: Renamed[] = []
  for (const [id, untold] of Object.entries(record?.untold ?? {})) {
    const tracked = record?.notes[untold.from]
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
function seed(core: Core, space: SpaceState, one: Matched) {
  const shape = shapeOf(one.entry.kind) ?? 'words'
  const epoch = one.item.epoch ?? 1
  core.made(one.entry.id, shape, epoch, seedOf(shape, one.entry.id, epoch, one.file), one.file ? 1 : 0)
  core.wanted(space.id).set(one.entry.id, { docSeq: one.item.docSeq ?? 0, epoch })
}
async function reconcile(core: Core, space: SpaceState, one: Matched, update: Uint8Array, seq: number): Promise<void> {
  const shape = shapeOf(one.entry.kind) ?? 'words'
  const epoch = one.item.epoch ?? 1
  const remote = fileOfUpdates(shape, update)
  const local = one.file
  const doc = core.made(one.entry.id, shape, epoch)
  doc.took(update, seq)
  doc.pulledTo(one.item.docSeq ?? 0)
  core.wanted(space.id).delete(one.entry.id)
  const remoteDigest = await core.world.digest(remote)
  if (local === remote) {
    // Nothing to do: the two agree.
  } else if (!new Said(local).readable(shape)) {
    // A plane another program cut short or left with conflict markers is no edit of it:
    // the account's stands, and the file is kept as a version
    // before it is written (`project`).
  } else if (one.tracked?.hash === remoteDigest) {
    doc.becomes(remote, local)
  } else if (isUntouchedWelcome(one.entry.local_path, local)) {
    // Orden's own words, and nobody's: the account's note is the one there is.
  } else {
    const ancestor = one.tracked?.hash ? ((await core.world.ancestor?.(one.entry.id, one.tracked.hash)) ?? null) : null
    if (ancestor !== null) {
      const sides = { base: ancestor, local, remote, times: { local: core.world.now(), remote: 0 } }
      merges(core, space, doc, sides, { t: 'file', base: ancestor, local })
    } else if (local.includes(remote)) {
      doc.becomes(remote, local)
    } else if (!one.tracked && !remote.includes(local)) {
      const path = await copyPath(core, space, one.entry.name, folderOf(one.entry.local_path))
      const copy = space.entries.get((await made(core, space, { path, folder: false, text: local })) ?? '')
      if (copy) space.put(copy, { local_path: '', written_hash: null })
    } else if (!remote.includes(local)) {
      core.hold(doc, { t: 'file', base: remote, local }, null)
    }
  }
  doc.filed(local)
}
const UNSURE = 0
export async function leftFrom(
  core: Core,
  done: (space: string) => boolean = () => true,
): Promise<Record<string, LeftSpace>> {
  const out: Record<string, LeftSpace> = {}
  for (const space of core.spaces.values()) {
    if (!done(space.id)) continue
    out[space.row.root] = {
      spaceId: space.id,
      root: space.row.root,
      cursor: 0,
      notes: await core.use(() => confirmed(core, space), space),
      shared: space.row.role !== null && space.row.role !== 'owner',
      ...(space.rootId ? { rootId: space.rootId } : {}),
      ...(space.left ? { left: space.left } : {}),
    }
  }
  return out
}
export async function leftAsSent(
  core: Core,
  done: (space: string) => boolean = () => true,
): Promise<Record<string, LeftSpace>> {
  const found = await leftFrom(core, done)
  for (const left of Object.values(found)) {
    const space = core.spaces.get(left.spaceId)
    if (!space) continue
    const pathOf = (id: string): string => {
      const names: string[] = []
      for (let at = space.entries.get(id); at; at = at.parent === null ? undefined : space.entries.get(at.parent)) {
        names.unshift(at.name)
      }
      return names.join('/')
    }
    left.notes = Object.fromEntries(Object.values(left.notes).map((one) => [pathOf(one.id), one]))
  }
  return found
}
async function confirmed(core: Core, space: SpaceState): Promise<Record<string, LeftNote>> {
  const notes: Record<string, LeftNote> = {}
  for (const entry of space.entries.values()) {
    if (entry.deleted || !entry.local_path || entry.seq === null || !shapeOf(entry.kind)) continue
    if (entry.mark === ASIDE) continue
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
