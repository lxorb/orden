import { absurd } from '@orden/contracts'
import {
  foreignCopy,
  inForeignCopy,
  repositioned,
  type ItemMeta,
  type MetaPatch,
  type TreeEntry,
} from '@orden/sync-core'
import type { EngineEvents, Engine as AskedEngine } from './asking.svelte'
import { type Answer, Core } from './core'
import {
  atOrUnder,
  carried,
  described,
  intended,
  kindOfName,
  made,
  mergeableAfter,
  moved,
  placed as placedRows,
  removed,
  restored,
  unsynced,
} from './create'
import { arrived, holdsDocuments, standingIn, UNPROVEN } from './arrived'
import type { Doc } from './docs'
import { HeldList, type Names } from './held'
import { holdsDocument, unixLines } from './kinds'
import { holderOf } from '@orden/markdown/pages'
import { claimed, restNoLonger, waitsForBytes } from './files'
import { foldedOut, foldIn, hashWritten, type Landing, landing } from './ingest'
import { away, awayUnder, keepingChange, type LettingGo, trim, used, usedChanges } from './keeping'
import { isLocal, localPass } from './local'
import { hiddenPath, type SpaceState, windowsPath } from './places'
import { pass, type Passed, pullNow, resting, settleDisk } from './pass'
import { project } from './project'
import { keepLosers, rejoin, typedSince } from './rejoin'
import { type Absent, judgeDrive, judgeRoot, rootIdOf, tooMany, UNTOLD_ROOT } from '../../platform/src/api'
import { type Change, type EntryRow, type SyncStore } from './store'
import { ChangedSince, type World, wordsToKeep } from './world'

type Listeners = { [T in keyof EngineEvents]: Set<(event: EngineEvents[T]) => void> }
export interface Starting {
  names?: Names
}
export interface AwayFile {
  id: string
  space: string
  path: string
  relative: string
  size: number
  modified: number
  docSeq: number
}
export interface Placed {
  space: SpaceState
  path: string
}
export class Engine implements AskedEngine {
  readonly held: HeldList
  private readonly listeners: Listeners = {
    resurrected: new Set(),
    unsynced: new Set(),
    said: new Set(),
    file: new Set(),
    free: new Set(),
    placed: new Set(),
  }
  private constructor(
    readonly core: Core,
    names: Names,
  ) {
    this.held = new HeldList(core, names)
    core.events.resurrected = (event) => this.emit('resurrected', event)
    core.events.unsynced = (event) => this.emit('unsynced', event)
    core.events.said = (words) => this.emit('said', { words })
    core.events.file = (event) => this.emit('file', event)
    core.events.placed = (event) => this.emit('placed', event)
    core.events.free = (event) => this.emit('free', event)
    core.events.held = () => void this.held.refresh()
  }
  static async start(world: World, store: SyncStore, how: Starting = {}): Promise<Engine> {
    const core = await Core.open(world, store)
    const engine = new Engine(core, how.names ?? ((device) => Promise.resolve(device ?? '')))
    await engine.held.refresh()
    return engine
  }
  get store(): Pick<SyncStore, 'read'> {
    return this.core.store
  }
  on<T extends keyof EngineEvents>(type: T, listener: (event: EngineEvents[T]) => void): () => void {
    const listening: Set<(event: EngineEvents[T]) => void> = this.listeners[type]
    listening.add(listener)
    return () => listening.delete(listener)
  }
  private emit<T extends keyof EngineEvents>(type: T, event: EngineEvents[T]) {
    const listening: Set<(event: EngineEvents[T]) => void> = this.listeners[type]
    for (const listener of [...listening]) listener(event)
  }
  async pass(spaceId: string): Promise<Passed | null> {
    const space = this.core.spaces.get(spaceId)
    if (!space) return null
    try {
      return await this.core.use(async () => {
        await this.takenUp(space)
        return await (isLocal(space.id) ? localPass(this.core, space) : pass(this.core, space))
      })
    } finally {
      if (this.core.held.size || this.held.notes.length) await this.held.refresh()
    }
  }
  retryFiles(): void {
    restNoLonger(this.core)
  }
  waiting(spaceId: string): boolean {
    const space = this.core.spaces.get(spaceId)
    if (!space) return false
    if (space.outbox.some((one) => !waitsForBytes(this.core, space, one))) return true
    for (const entry of space.entries.values()) {
      if (this.core.hasPending(entry.id) && !this.core.isHeld(entry.id) && !resting(this.core, entry.id)) return true
    }
    return false
  }
  placed(path: string): Placed | null {
    const spaces = [...this.core.spaces.values()]
    for (const foldsCase of this.core.world.foldsCase ? [false, true] : [false]) {
      for (const space of spaces) {
        const inside = relative(space.row.root, path, foldsCase)
        if (inside !== null) return { space, path: inside }
      }
    }
    return null
  }
  entryAt(path: string) {
    const placed = this.placed(path)
    if (!placed || inForeignCopy(placed.path)) return null
    return placed.space.at(placed.path)
  }
  foreignCopies(): { space: SpaceState; entry: EntryRow }[] {
    const found: { space: SpaceState; entry: EntryRow }[] = []
    for (const space of this.core.spaces.values()) {
      for (const entry of space.entries.values()) {
        if (entry.seq === null || !space.isLive(entry.id)) continue
        if (!foreignCopy(entry.name) || (entry.parent && space.foreign(entry.parent))) continue
        found.push({ space, entry })
      }
    }
    return found
  }
  unsync(): Promise<number> {
    return this.core.use(async () => {
      const copies = this.foreignCopies()
      const changes = copies.flatMap(({ space, entry }) => unsynced(this.core, space, entry))
      await this.core.commit(changes)
      return copies.length
    })
  }
  private folderPlaced(folder: string): Placed | null {
    for (const foldsCase of this.core.world.foldsCase ? [false, true] : [false]) {
      for (const space of this.core.spaces.values()) {
        if (sameFolder(space.row.root, folder, foldsCase)) return { space, path: '' }
      }
    }
    return this.placed(folder)
  }
  placedIn(folder: string): string[] | null {
    const placed = this.folderPlaced(folder)
    if (!placed?.space.ordering.on) return null
    return placed.space.placedNames().get(placed.space.key(placed.path))?.names ?? null
  }
  placedFolders(root: string): Map<string, string[]> {
    const placed = this.folderPlaced(root)
    const out = new Map<string, string[]>()
    if (!placed?.space.ordering.on || placed.path) return out
    for (const { folder, names } of placed.space.placedNames().values()) out.set(folder, names)
    return out
  }
  keepsPlaces(folder: string): boolean {
    const placed = this.folderPlaced(folder)
    return !!placed?.space.ordering.on && placed.space.folderAt(placed.path) !== undefined
  }
  describedIn(root: string): Record<string, ItemMeta> | null {
    const placed = this.folderPlaced(root)
    if (!placed?.space.ordering.describes || placed.path) return null
    return Object.fromEntries(placed.space.described())
  }
  describe(root: string, patches: Readonly<Record<string, MetaPatch>>): Promise<string[] | null> {
    return this.core.use(async () => {
      const placed = this.folderPlaced(root)
      if (!placed?.space.ordering.describes || placed.path) return null
      const { space } = placed
      const left: string[] = []
      const ids = new Map<string, MetaPatch>()
      for (const [path, patch] of Object.entries(patches)) {
        const entry = space.at(path)
        if (entry && space.isLive(entry.id)) ids.set(entry.id, patch)
        else left.push(path)
      }
      if (ids.size) await this.core.commit(described(this.core, space, ids))
      return left
    })
  }
  arrange(folder: string, order: readonly string[], count: number): Promise<boolean> {
    return this.core.use(async () => {
      const placed = this.folderPlaced(folder)
      if (!placed?.space.ordering.on) return false
      const { space } = placed
      const children = space.childrenAt(placed.path)
      if (!children) return false
      const rows: TreeEntry[] = []
      let standing = 0
      for (const [at, name] of order.entries()) {
        const entry = children.get(name)
        if (!entry || rows.includes(entry)) continue
        rows.push(entry)
        if (at < count) standing = rows.length
      }
      await this.core.commit(placedRows(this.core, space, repositioned(rows, standing)))
      return true
    })
  }
  awayFiles(): AwayFile[] {
    const out: AwayFile[] = []
    for (const space of this.core.spaces.values()) {
      if (!space.keepsFew) continue
      const paths = space.paths()
      for (const entry of space.entries.values()) {
        const at = paths.get(entry.id)
        if (at === undefined || !away(space, entry)) continue
        out.push({
          id: entry.id,
          space: space.id,
          path: this.core.world.join(space.row.root, at),
          relative: at,
          size: entry.size ?? 0,
          modified: entry.mtime ?? 0,
          docSeq: this.core.wanted(space.id).get(entry.id)?.docSeq ?? 0,
        })
      }
    }
    return out
  }
  awayAt(path: string): Pick<AwayFile, 'id' | 'path' | 'size' | 'modified'> | null {
    if (this.core.handPaths.length) return null
    const placed = this.placed(path)
    const entry = this.entryAt(path)
    if (!placed || !entry || !away(placed.space, entry)) return null
    return { id: entry.id, path, size: entry.size ?? 0, modified: entry.mtime ?? 0 }
  }
  fetch(path: string): Promise<boolean | 'gone'> {
    return this.core.use(async () => {
      const placed = this.placed(path)
      if (!placed) return 'gone'
      const entry = placed.space.at(placed.path)
      if (entry && entry.kind !== 'folder') {
        if (entry.local_path) return true
        if (!away(placed.space, entry)) return 'gone'
        return this.bring(placed.space, [entry])
      }
      const left = awayUnder(placed.space, placed.path)
      if (!entry && !left.length) return 'gone'
      return this.bring(placed.space, left)
    })
  }
  private async bring(space: SpaceState, entries: readonly EntryRow[]): Promise<boolean> {
    if (!entries.length) return true
    const ids = new Set(entries.map((one) => one.id))
    for (const id of ids) this.core.asked.add(id)
    const life = this.core.life
    if (!(await pullNow(this.core, space, ids, () => this.core.life === life))) return false
    for (const one of entries) {
      if (one.local_path || this.core.isHeld(one.id)) continue
      const doc = await this.core.doc(one.id)
      if (doc) await this.core.commit(await project(this.core, space, one, doc))
    }
    if (entries.some((one) => !one.local_path)) return false
    let kept = false
    for (const one of entries) {
      this.core.asked.delete(one.id)
      const doc = await this.core.doc(one.id)
      kept = used(this.core, space, one.id, doc?.text().length) || kept
    }
    await this.core.commit(kept ? [keepingChange(space)] : [])
    return true
  }
  private async carryAway(was: Placed, now: Placed): Promise<boolean> {
    const left = awayUnder(was.space, was.path)
    if (!left.length) return true
    if (!(await this.bring(was.space, left))) return false
    const { world } = this.core
    for (const one of left) {
      const rest = one.local_path.slice(was.path.length)
      await now.space.disk.move(
        world.join(was.space.row.root, one.local_path),
        world.join(now.space.row.root, `${now.path}${rest}`),
        'file',
      )
    }
    return true
  }
  keptIds(spaceId: string): string[] {
    const space = this.core.spaces.get(spaceId)
    if (!space?.keepsFew) return []
    return [...space.entries.values()].flatMap((entry) =>
      entry.local_path && this.core.hasDoc(entry.id) ? [entry.id] : [],
    )
  }
  keepingFew(): { id: string; root: string }[] {
    return [...this.core.spaces.values()].flatMap((space) =>
      space.keepsFew ? [{ id: space.id, root: space.row.root }] : [],
    )
  }
  keepWhole(spaceId: string): Promise<void> {
    return this.core.use(async () => {
      const space = this.core.spaces.get(spaceId)
      if (!space || space.keeping.refused) return
      space.keeping.refused = true
      await this.core.commit([keepingChange(space)])
    })
  }
  isLive(id: string): boolean {
    return this.core.spaceOf(id)?.isLive(id) ?? false
  }
  trim(budget: number, how: LettingGo): Promise<number> {
    return this.core.use(() => trim(this.core, budget, how))
  }
  created(path: string, folder: boolean, text?: string, mergeable?: string): Promise<string | null> {
    return this.core.use(() => this.core.oneAt(path, () => this.make(path, folder, text, mergeable)))
  }
  private async make(path: string, folder: boolean, text?: string, mergeable?: string): Promise<string | null> {
    const placed = this.placed(path)
    if (!placed) return null
    if (placed.space.rootId === null) await this.takenUp(placed.space)
    const there = placed.space.at(placed.path)
    if (there) {
      if (mergeable !== undefined) await this.core.commit(mergeableAfter(placed.space, there, mergeable))
      return null
    }
    if (folder && placed.space.folderAt(placed.path) !== undefined) return null
    const awaited = folder ? null : placed.space.awaitedAt(placed.path)
    if (awaited && (await claimed(this.core, placed.space, awaited, placed.path))) return null
    if (!folder && (await this.heldPaper(path))) return null
    const { id, changes } = await made(this.core, placed.space, {
      path: placed.path,
      folder,
      ...(text === undefined ? {} : { text }),
      ...(mergeable === undefined ? {} : { mergeable }),
    })
    await this.core.commit(changes)
    await this.settle(placed.space)
    return id
  }
  moved(from: string, to: string): Promise<void> {
    return this.core.use(() => this.move(from, to))
  }
  private async move(from: string, to: string): Promise<void> {
    const was = this.placed(from)
    const now = this.placed(to)
    if (!was || !now) return
    if (now.space.rootId === null) await this.takenUp(now.space)
    if (await this.heldPaper(to)) {
      await this.remove(from, 'person')
      return
    }
    if (was.space !== now.space) {
      if (!(await this.carryAway(was, now))) {
        const kind = was.space.at(was.path)?.kind === 'folder' ? 'folder' : 'file'
        await was.space.disk.move(to, from, kind)
        return
      }
      const inside = atOrUnder(was.space, was.path)
        .map((entry) => ({ kind: entry.kind, rest: entry.local_path.slice(was.path.length) }))
        .sort((a, b) => a.rest.split('/').length - b.rest.split('/').length)
      await this.remove(from, 'person')
      if (!inside.length) {
        const seen = await now.space.disk.look(to)
        switch (seen.kind) {
          case 'text':
            await this.make(to, false, seen.text)
            break
          case 'gone':
            break
          case 'unread':
            await this.make(to, await now.space.disk.folder(to).catch(() => false))
            break
          default:
            absurd(seen)
        }
      }
      for (const one of inside) {
        const path = this.core.world.join(now.space.row.root, `${now.path}${one.rest}`)
        if (one.kind === 'folder') await this.make(path, true)
        else if (!holdsDocument(one.kind)) await this.make(path, false)
        else {
          const kept = await wordsToKeep(now.space.disk, path)
          if (kept) await this.make(path, false, kept.text)
        }
      }
      return
    }
    const entry = was.space.at(was.path)
    const here = !entry || (await was.space.disk.here())
    await this.core.commit(
      here ? moved(this.core, was.space, was.path, now.path) : intended(this.core, was.space, entry, now.path),
    )
    await this.settle(was.space)
  }
  async moving(from: string, to: string, run: () => Promise<void>): Promise<void> {
    const was = this.placed(from)
    const now = this.placed(to)
    const entry = was?.space.at(was.path)
    if (was && was.space !== now?.space) {
      await this.leaving(was, entry?.id, run)
      return
    }
    if (!was || !now || !entry || was.space !== now.space || inForeignCopy(now.path) || (await this.heldPaper(to))) {
      await run()
      return
    }
    const { space } = was
    const release = await this.handle(was, entry.id, [from, to])
    const name = space.shown().entries.get(entry.id)?.name
    try {
      await this.core.use(() => this.core.commit(intended(this.core, space, entry, now.path)))
      try {
        await run()
      } catch (error) {
        await this.core.use(() => this.core.commit(intended(this.core, space, entry, was.path, name)))
        throw error
      }
      await this.core.use(async () => {
        if (await space.disk.here()) await this.core.commit(carried(space, was.path, now.path))
      })
    } finally {
      release()
    }
    await this.core.use(() => this.settle(space))
  }
  private async leaving(was: Placed, id: string | undefined, run: () => Promise<void>): Promise<void> {
    const { space } = was
    const here = await this.core.use(() => this.bring(space, awayUnder(space, was.path)))
    if (!here) throw new Error(`${was.path} is not all on this device, and the account could not be reached`)
    const release = await this.handle(was, id, [])
    try {
      await run()
    } finally {
      release()
    }
  }
  async removing(path: string, run: () => Promise<unknown>): Promise<void> {
    const placed = this.placed(path)
    const release = await this.handle(placed, placed?.space.at(placed.path)?.id, [path])
    try {
      const hash = placed && !this.core.firsts.has(placed.space.id) ? await this.hashAt(placed.space, path) : ''
      const back = await run()
      await this.core.use(() => this.remove(path, 'person', typeof back === 'string' ? back : undefined, hash))
    } finally {
      release()
    }
  }
  private async handle(placed: Placed | null, id: string | undefined, paths: readonly string[]): Promise<() => void> {
    const { inHand, handPaths } = this.core
    const entries = placed ? atOrUnder(placed.space, placed.path) : []
    for (const entry of entries) inHand.set(entry.id, (inHand.get(entry.id) ?? 0) + 1)
    const held = paths.map((one) => this.normed(one))
    handPaths.push(...held)
    const release = () => {
      for (const entry of entries) {
        const left = (inHand.get(entry.id) ?? 1) - 1
        if (left) inHand.set(entry.id, left)
        else inHand.delete(entry.id)
      }
      for (const one of held) {
        const at = handPaths.indexOf(one)
        if (at >= 0) handPaths.splice(at, 1)
      }
    }
    if (placed) {
      const { space, path } = placed
      await Promise.all(entries.flatMap((entry) => space.settling.get(entry.id) ?? []))
      if (space.at(path)?.id !== id) {
        release()
        throw new ChangedSince(path)
      }
    }
    return release
  }
  private normed(path: string): string {
    return norm(this.placed(path)?.space.row.root ?? path, path)
  }
  ownWork(path: string): boolean {
    const at = this.normed(path)
    const folded = (one: string) => (this.core.world.foldsCase ? one.toLowerCase() : one)
    for (const one of this.core.handPaths) {
      if (folded(at) === folded(one) || folded(at).startsWith(`${folded(one)}/`)) return true
    }
    const placed = this.placed(path)
    if (!placed) return false
    const { space } = placed
    const wanted = space.paths()
    for (const entry of space.heldAt(placed.path)) {
      if (wanted.get(entry.id) !== entry.local_path) return true
    }
    for (const id of space.wantedAt(placed.path)) {
      const entry = space.entries.get(id)
      if (entry && entry.local_path !== wanted.get(id)) return true
    }
    return false
  }
  private async heldPaper(path: string): Promise<boolean> {
    const holder = holderOf(path)
    return holder !== null && (await this.placed(path)?.space.disk.look(holder))?.kind === 'text'
  }
  removed(path: string, back?: string): Promise<void> {
    return this.core.use(() => this.remove(path, 'person', back))
  }
  missing(path: string, by: Absent): Promise<void> {
    return this.core.use(() => this.remove(path, by))
  }
  missed(space: SpaceState, known: readonly EntryRow[], unseen: readonly EntryRow[]): Promise<void> {
    const file = (one: EntryRow) => one.kind !== 'folder'
    return this.core.use(async () => {
      const lost = await this.lostOf(space, unseen)
      const held = [...space.entries.values()].filter((one) => one.local_path && !lost.has(one))
      const words = new Set(held.map((one) => one.written_hash))
      const nowhere = [...lost].filter((one) => file(one) && !(one.written_hash && words.has(one.written_hash)))
      const missed = { lost: nowhere.length, of: known.filter(file).length }
      if (tooMany(missed)) await this.comeBack(space, lost)
      for (const one of lost) {
        const path = this.core.world.join(space.row.root, one.local_path)
        const absent = one.local_path ? await space.disk.absent(path, missed) : null
        if (absent) await this.remove(path, absent)
      }
    })
  }
  drive(space: SpaceState, path: string, drive: string | undefined, seen: ReadonlySet<string>): Promise<boolean> {
    return this.core.use(async () => {
      const now = drive === undefined ? undefined : rootIdOf(drive)
      const folder = space.at(path)
      if (folder?.kind !== 'folder' || (!folder.written_hash && !now)) return true
      const files = space.inside(path).filter((one) => one.kind !== 'folder' && !hiddenPath(one.local_path))
      const unseen = files.filter((one) => !seen.has(space.key(one.local_path)))
      const full = this.core.world.join(space.row.root, path)
      const mark = judgeDrive(full, folder.written_hash, now, files.length, files.length - unseen.length)
      if (!mark) return false
      folder.written_hash = now ?? null
      await this.core.commit(this.core.entryChanges([folder]))
      if (!mark.absent) await this.comeBack(space, await this.lostOf(space, unseen))
      return true
    })
  }
  private async lostOf(space: SpaceState, unseen: readonly EntryRow[]): Promise<ReadonlySet<EntryRow>> {
    const lost = new Set<EntryRow>()
    for (const one of unseen) {
      const path = this.core.world.join(space.row.root, one.local_path)
      if (!one.local_path || one.deleted || this.ownWork(path) || (await space.disk.exists(path))) continue
      if (!(await space.disk.evicted(path))) lost.add(one)
    }
    return lost
  }
  private async comeBack(space: SpaceState, lost: ReadonlySet<EntryRow>): Promise<void> {
    for (const one of lost) if (one.kind !== 'file' || one.seq !== null) one.local_path = ''
    space.changed()
    await this.core.commit(this.core.entryChanges(lost))
    await this.settle(space)
  }
  rooted(space: SpaceState): Promise<boolean> {
    return this.core.use(() => this.takenUp(space, true))
  }
  private async takenUp(space: SpaceState, scanning = false): Promise<boolean> {
    const again = scanning && space.rootId === UNTOLD_ROOT
    if (!again && (await space.disk.here())) return true
    if (!this.core.firsts.has(space.id)) return false
    const { root } = space.row
    const full = (entry: EntryRow) => this.core.world.join(root, entry.local_path)
    const known = [...space.entries.values()].filter(
      (entry) => entry.local_path && !entry.deleted && !hiddenPath(entry.local_path) && !space.foreign(entry.id),
    )
    const files = known.filter((entry) => entry.kind !== 'folder')
    const looks = scanning || space.rootId === null
    const look = await space.disk.lookedAt(async (disk, now) => {
      if (!looks) return null
      const listed = (await disk.holds(root))?.map((path) => relative(root, path, this.core.world.foldsCase) ?? '')
      const names = listed && new Set(listed.map((path) => space.key(path)))
      const found = new Set<EntryRow>()
      for (const entry of files) {
        const there = names
          ? names.has(space.key(entry.local_path))
          : entry.kind === 'file'
            ? (await disk.sizeOf(full(entry))) !== null
            : (await disk.look(full(entry))).kind === 'text'
        if (there) found.add(entry)
      }
      const mark = judgeRoot(root, space, now, files.length, found.size, !listed || holdsDocuments(listed))
      const missing = new Set<EntryRow>()
      if (!mark || mark.absent) return { mark, missing, standing: [] }
      for (const entry of known) {
        if (found.has(entry) || this.ownWork(full(entry)) || (await disk.exists(full(entry)))) continue
        missing.add(entry)
      }
      const paths = listed ?? [...found].map((entry) => entry.local_path)
      const standing = mark.replaced ? await standingIn(this.core, space, disk, paths, missing) : []
      return { mark, missing, standing }
    })
    if (!look) judgeRoot(root, space, null, 0, 0, true)
    if (!look?.seen.mark) return false
    const { mark, missing, standing } = look.seen
    if (mark.absent) return true
    for (const entry of missing) entry.local_path = ''
    const here = mark.replaced ? files.filter((entry) => !missing.has(entry)) : []
    for (const entry of here) entry.written_hash = UNPROVEN
    const judged = await arrived(this.core, space, standing)
    const unproven = here.filter((entry) => entry.written_hash === UNPROVEN)
    space.changed()
    const changes = [...this.core.entryChanges([...missing, ...unproven]), ...judged]
    await this.core.commit([...changes, ...this.core.rootSeen(space, mark)])
    if (standing.length) await this.settle(space)
    return true
  }
  restored(path: string, back: string): Promise<boolean> {
    return this.core.use(async () => {
      const placed = this.placed(path)
      if (!placed) return false
      const changes = await restored(this.core, placed.space, back, placed.path)
      if (changes === null) return false
      await this.core.commit(changes)
      await this.settle(placed.space)
      return true
    })
  }
  private async hashAt({ disk }: SpaceState, path: string): Promise<string> {
    const world = this.core.world
    if (!holdsDocument(kindOfName(path))) {
      const bytes = await disk.readBytes(path)
      return bytes && world.blobs ? world.blobs.hash(bytes) : ''
    }
    const seen = await disk.look(path)
    return seen.kind === 'text' ? world.digest(unixLines(seen.text)) : ''
  }
  private async remove(path: string, by: 'person' | Absent, back?: string, hash = ''): Promise<void> {
    const placed = this.placed(path)
    if (!placed) return
    if (await placed.space.disk.evicted(path)) return
    await hashWritten(this.core, atOrUnder(placed.space, placed.path))
    const { space } = placed
    const early = this.core.removedEarly(space.id, placed.path, { hash, id: space.at(placed.path)?.id ?? null })
    await this.core.commit([...early, ...removed(this.core, space, placed.path, by, back)])
    await this.settle(placed.space)
    await this.held.refresh()
  }
  private async settle(space: SpaceState) {
    await settleDisk(this.core, space, !isLocal(space.id))
  }
  foldWritten(id: string): Promise<void> {
    return this.core.use(async () => {
      const space = this.core.spaceOf(id)
      const entry = space?.entries.get(id)
      if (space && entry) await this.core.commit(await foldIn(this.core, space, entry))
    })
  }
  landing(id: string, disk: string | null, words: string | null): Promise<Landing> {
    return this.core.use(async () => {
      const space = this.core.spaceOf(id)
      const entry = space?.entries.get(id)
      return space && entry ? landing(this.core, space, entry, disk, words) : 'unread'
    })
  }
  keepLost(id: string, lost: { local: boolean; remote: boolean }, local: string, remote: string): Promise<void> {
    return this.core.use(async () => {
      const space = this.core.spaceOf(id)
      if (!space) return
      await this.core.commit(keepLosers(this.core, space, id, lost, local, remote))
    })
  }
  async typedSince(doc: Doc, answer: Answer, base: string, words: string): Promise<void> {
    const space = this.core.spaceOf(doc.id)
    if (space) await this.core.commit(typedSince(this.core, space, doc, answer, base, words))
  }
  saves(id: string): void {
    const holding = this.core.held.get(id)
    if (holding) holding.saved = true
  }
  written(doc: Doc): Promise<void> {
    return this.core.use(async () => {
      const space = this.core.spaceOf(doc.id)
      const entry = space?.entries.get(doc.id)
      doc.flush()
      await this.core.commit(this.core.docChanges(doc))
      if (space && entry && !this.core.isHeld(doc.id)) {
        await this.core.commit(await project(this.core, space, entry, doc))
      }
    })
  }
  holdFile(doc: Doc, base: string, local: string): Promise<void> {
    return this.core.commit(this.core.holdChanges(doc, { t: 'file', base, local }, null))
  }
  pause(): Promise<void> {
    return this.core.use(() => this.paused())
  }
  private async paused(): Promise<void> {
    const changes: Change[] = []
    for (const doc of [...this.core.docs.values()]) {
      if (this.core.pinned.has(doc.id) || !doc.flush()) continue
      changes.push(...this.core.docChanges(doc))
      const space = this.core.spaceOf(doc.id)
      const entry = space?.entries.get(doc.id)
      if (space && entry) changes.push(...(await project(this.core, space, entry, doc)))
    }
    await this.core.commit(changes)
  }
  foreign(path: string): Promise<void> {
    return this.core.use(async () => {
      const placed = this.placed(path)
      const entry = this.entryAt(path)
      if (!placed || !entry) return
      if (entry.kind === 'file') {
        this.core.touched.add(entry.id)
        return
      }
      await this.core.commit(await foldedOut(this.core, placed.space, entry))
    })
  }
  stamped(path: string, mtime: number, size: number): Promise<void> {
    return this.core.use(async () => {
      const placed = this.placed(path)
      const entry = placed?.space.at(placed.path)
      if (!placed || !entry || !(await placed.space.disk.here())) return
      if (entry.kind === 'file' && this.core.touched.has(entry.id)) {
        this.core.stampWaiting.set(entry.id, { mtime, size })
        return
      }
      entry.mtime = mtime
      entry.size = size
      await this.core.commit(this.core.entryChanges([entry]))
    })
  }
  meet(id: string, update: Uint8Array): Promise<'go' | 'hold'> {
    return this.core.use(async () => {
      const doc = this.core.docs.get(id)
      const space = this.core.spaceOf(id)
      if (!doc || !space || this.core.isHeld(id)) return 'hold'
      doc.flush()
      const by = this.core.by.get(id) ?? null
      const met = await rejoin(this.core, space, doc, update, doc.seq, this.core.world.now(), by)
      await this.core.commit(met.changes)
      return met.held ? 'hold' : 'go'
    })
  }
  acked(id: string, seq: number, sv: Uint8Array): Promise<void> {
    return this.core.use(async () => {
      const doc = this.core.docs.get(id)
      if (!doc) return
      doc.flush()
      doc.acked(seq, sv)
      await this.core.commit(this.core.docChanges(doc))
    })
  }
  joins(id: string): boolean {
    const space = this.core.spaceOf(id)
    const entry = space?.entries.get(id)
    if (!space || !entry?.local_path || entry.written_hash === UNPROVEN) return false
    return this.core.hasDoc(id) && this.core.firsts.has(space.id)
  }
  hold(id: string): Promise<Doc | null> {
    return this.core.use(async () => {
      const doc = await this.core.doc(id)
      if (!doc) return null
      this.core.pinned.add(id)
      doc.open()
      const space = this.core.spaceOf(id)
      if (space) await this.core.commit(usedChanges(this.core, space, id))
      await this.foldWritten(id)
      return doc
    })
  }
  letGo(id: string): Promise<void> {
    return this.core.use(async () => {
      this.core.pinned.delete(id)
      const doc = this.core.docs.get(id)
      if (!doc) return
      doc.flush()
      await this.core.commit(this.core.dirtyChanges())
    })
  }
  flush(): Promise<void> {
    return this.core.use(() => this.writtenDown())
  }
  quit(): Promise<void> {
    return this.core.use(async () => {
      await this.writtenDown()
      await this.core.endedCleanly()
    })
  }
  private async writtenDown(): Promise<void> {
    for (const doc of this.core.docs.values()) doc.flush()
    await this.core.commit(this.core.dirtyChanges())
  }
  stop() {
    this.core.life += 1
    for (const doc of this.core.docs.values()) doc.close()
  }
}
const ALIASES: readonly [RegExp, string][] = [
  [/^(?:\\\\|\/\/)\?[\\/]UNC[\\/]/i, '//'],
  [/^(?:\\\\|\/\/)\?[\\/]/, ''],
  [/^\/private(?=\/(?:var|tmp|etc)(?:\/|$))/, ''],
  [/^\/data\/user\/0(?=\/|$)/, '/data/data'],
]
function canonical(path: string): string {
  return ALIASES.reduce((out, [from, to]) => out.replace(from, to), path)
}
function norm(root: string, value: string): string {
  const plain = canonical(value)
  const windows = windowsPath(canonical(root))
  return (windows ? plain.replace(/\\/g, '/').replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : plain).replace(
    /\/+$/,
    '',
  )
}
function sameFolder(root: string, folder: string, foldsCase: boolean): boolean {
  const base = norm(root, root)
  const full = norm(root, folder)
  return foldsCase ? full.toLowerCase() === base.toLowerCase() : full === base
}
export function relative(root: string, path: string, foldsCase: boolean): string | null {
  const base = norm(root, root)
  const full = norm(root, path)
  if (full.length <= base.length) return null
  const head = full.slice(0, base.length)
  const same = foldsCase ? head.toLowerCase() === base.toLowerCase() : head === base
  if (!same || full.charAt(base.length) !== '/') return null
  return full.slice(base.length + 1)
}
