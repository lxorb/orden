import { absurd } from '@orden/contracts'
import { foreignCopy, repositioned, type ItemMeta, type MetaPatch, type TreeEntry } from '@orden/sync-core'
import { Alone } from './alone'
import type { EngineEvents, Engine as AskedEngine, Returned } from './asking.svelte'
import { type Answer, Core, failed, type Stamp } from './core'
import {
  atOrUnder,
  carried,
  described,
  goalAt,
  intended,
  kindOfName,
  keptName,
  makes,
  mergeableAfter,
  moved,
  placed as placedRows,
  type Ready,
  readied,
  removed,
  restored,
  unsynced,
} from './create'
import { arrived, holdsDocuments, proofIn, standingIn, UNPROVEN } from './arrived'
import type { First } from './migrate'
import type { Doc } from './docs'
import { HeldList, type Names } from './held'
import { holdsDocument, unixLines } from './kinds'
import { holderOf } from '@orden/markdown/pages'
import { claimed, restNoLonger, waitsForBytes, waitsForRight } from './files'
import { foldedOut, foldIn, hashWritten, type Landing, landing } from './ingest'
import { away, awayUnder, goes, type LettingGo, trim, used } from './keeping'
import { isLocal, localPass } from './local'
import { missing, type Missing } from './missing'
import { hiddenPath, nameOf, norm, rerooted, type Saved, type SpaceState } from './places'
import { awaitsBytes, handing, pass, type Passed, pullNow, readOnly, resting, settleDisk } from './pass'
import { project } from './project'
import { keepLosers, rejoin, typedSince } from './rejoin'
import {
  type Absent,
  isPictureCopy,
  judgeDrive,
  isRoot,
  judgeRoot,
  missedBy,
  rootBy,
  rootIdOf,
  sayRoot,
  tooMany,
  UNTOLD_ROOT,
} from '../../platform/src/api'
import type { EntryRow, SyncStore } from './store'
import { type Goer, inOrder } from './went'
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
interface Held {
  readonly row: EntryRow | null
  readonly named: () => string
  readonly stands: () => boolean
}
export class Engine implements AskedEngine {
  readonly held: HeldList
  private readonly unheard = new Map<string, boolean>()
  private readonly listeners: Listeners = {
    resurrected: new Set(),
    unsynced: new Set(),
    said: new Set(),
    file: new Set(),
    free: new Set(),
    placed: new Set(),
    due: new Set(),
    folder: new Set(),
    returned: new Set(),
  }
  private constructor(
    readonly core: Core,
    names: Names,
  ) {
    this.held = new HeldList(core, names)
    core.events.resurrected = (event) => {
      void names(event.device).then((device) => this.emit('resurrected', { ...event, device }))
    }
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
  async pass(spaceId: string, told = false): Promise<(Passed & { stranger: boolean }) | null> {
    const space = this.core.spaces.get(spaceId)
    if (!space) return null
    try {
      return await this.core.use(async () => {
        const stranger = (await this.takenUp(space)) === 'stranger'
        const passed = await (isLocal(space.id) ? localPass(this.core, space) : pass(this.core, space, told))
        this.tellReturned(space)
        return { ...passed, stranger }
      }, space)
    } finally {
      if (this.core.held.size || this.held.notes.length) await this.held.refresh()
      for (const [path, folder] of [...this.unheard]) {
        this.unheard.delete(path)
        const heard = this.hears(path, folder, true).then(() => this.settles(this.placed(path)?.space))
        await heard.catch(() => undefined)
      }
    }
  }
  async formerAsides(space: SpaceState): Promise<void> {
    if (this.core.asidesShown.has(space.id)) return
    const { formerAsidesShown } = await import('./former-asides')
    await formerAsidesShown(this, space)
  }
  retryFiles(): void {
    restNoLonger(this.core)
  }
  waiting(spaceId: string): boolean {
    const space = this.core.spaces.get(spaceId)
    if (!space) return false
    const waits = space.ops().filter((one) => waitsForBytes(this.core, space, one) || waitsForRight(space, one))
    if (space.outbox.length > waits.length) return true
    for (const entry of space.entries.values()) {
      if (entry.seq === null || this.core.isHeld(entry.id) || resting(this.core, space, entry.id)) continue
      if (this.core.hasPending(entry.id)) return true
    }
    return false
  }
  private find(path: string, fits: (inside: string) => boolean): Placed | null {
    for (const foldsCase of this.core.world.foldsCase ? [false, true] : [false]) {
      for (const space of this.core.spaces.values()) {
        const inside = within(space.row.root, path, foldsCase)
        if (inside !== null && fits(inside)) return { space, path: inside }
      }
    }
    return null
  }
  placed(path: string): Placed | null {
    return this.find(path, (inside) => inside !== '')
  }
  private at<T>(path: string, work: () => Promise<T>): Promise<T> {
    return this.core.use(work, this.placed(path)?.space)
  }
  private of<T>(id: string, work: () => Promise<T>): Promise<T> {
    return this.core.use(work, this.core.spaceOf(id))
  }
  entryAt(path: string) {
    const placed = this.placed(path)
    return placed?.space.knownAt(placed.path) ?? null
  }
  heldAt(path: string) {
    const placed = this.placed(path)
    return placed?.space.heldAt(placed.path) ?? null
  }
  leavesOut(path: string): boolean {
    const placed = this.placed(path)
    return placed?.space.leavesOut(placed.path) ?? false
  }
  foreignCopies(): { space: SpaceState; entry: EntryRow }[] {
    const found: { space: SpaceState; entry: EntryRow }[] = []
    for (const space of this.core.spaces.values()) {
      for (const entry of space.entries.values()) {
        if (entry.seq === null || !space.isLive(entry.id)) continue
        const above =
          space
            .paths()
            .get(entry.parent ?? '')
            ?.split('/') ?? []
        if (!foreignCopy(entry.name) || above.some(foreignCopy)) continue
        found.push({ space, entry })
      }
    }
    return found
  }
  unsync(): Promise<number> {
    return this.core.use(async () => {
      const copies = this.foreignCopies()
      for (const { space, entry } of copies) unsynced(this.core, space, entry)
      await this.core.commit()
      return copies.length
    })
  }
  private folderPlaced(folder: string): Placed | null {
    return this.find(folder, (inside) => inside === '') ?? this.placed(folder)
  }
  spaceHolding(path: string): SpaceState | null {
    return this.folderPlaced(path)?.space ?? null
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
        const entry = space.knownAt(path)
        if (entry && space.isLive(entry.id)) ids.set(entry.id, patch)
        else left.push(path)
      }
      described(this.core, space, ids)
      await this.core.commit()
      return left
    }, this.folderPlaced(root)?.space)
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
      placedRows(this.core, space, repositioned(rows, standing))
      await this.core.commit()
      return true
    }, this.folderPlaced(folder)?.space)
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
          path: space.full(at),
          relative: at,
          size: entry.size ?? 0,
          modified: entry.mtime ?? 0,
          docSeq: this.core.wanted(space.id).get(entry.id)?.docSeq ?? 0,
        })
      }
    }
    return out
  }
  lacking(spaces: readonly SpaceState[], listed: (space: string) => number | undefined): Missing {
    return missing(this.core, spaces, listed)
  }
  awaitsBytes(spaces: readonly SpaceState[]): boolean {
    return spaces.some((space) => awaitsBytes(this.core, space))
  }
  awayAt(path: string): Pick<AwayFile, 'id' | 'path' | 'size' | 'modified'> | null {
    if (this.core.hands.size) return null
    const placed = this.placed(path)
    const entry = this.entryAt(path)
    if (!placed || !entry || !away(placed.space, entry)) return null
    return { id: entry.id, path, size: entry.size ?? 0, modified: entry.mtime ?? 0 }
  }
  fetch(...paths: string[]): Promise<boolean | 'gone'> {
    return this.core.use(async () => {
      const left = new Map<SpaceState, EntryRow[]>()
      for (const path of paths) {
        await this.core.ended(this.placed(path)?.space)
        const placed = this.placed(path)
        const found = placed && awayFrom(placed)
        if (found) left.set(placed.space, [...(left.get(placed.space) ?? []), ...found])
      }
      if (!left.size) return 'gone'
      let here = true
      for (const [space, entries] of left) here = (await this.bring(space, entries)) && here
      return here
    })
  }
  private async bring(space: SpaceState, entries: readonly EntryRow[]): Promise<boolean> {
    if (!entries.length) return true
    const ids = new Set(entries.map((one) => one.id))
    for (const id of ids) this.core.asked.add(id)
    if (!(await pullNow(this.core, space, ids))) return false
    for (const one of entries) {
      if (one.local_path || this.core.isHeld(one.id)) continue
      const doc = await this.core.doc(one.id)
      if (doc) await project(this.core, space, one, doc)
    }
    await this.core.commit()
    return entries.every((one) => one.local_path)
  }
  private async carryAway(was: Placed, now: Placed): Promise<boolean> {
    const left = awayUnder(was.space, was.path)
    if (!left.length) return true
    if (!(await this.bring(was.space, left))) return false
    for (const one of left) {
      const to = rerooted(one.local_path, was.path, now.path)
      await now.space.changes(`:${to}`, { t: 'make', to }, (disk) =>
        disk.move(was.space.full(one.local_path), now.space.full(to), 'file'),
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
      if (!space?.keeping.refused) space?.keeps({ refused: true })
      await this.core.commit()
    })
  }
  isLive(id: string): boolean {
    return this.core.spaceOf(id)?.isLive(id) ?? false
  }
  trim(budget: number, how: LettingGo): Promise<number> {
    return this.core.use(() => trim(this.core, budget, how))
  }
  created(path: string, folder: boolean, text?: string, mergeable?: string): Promise<string | null> {
    return this.at(path, () => {
      if (this.leavesOut(path)) return Promise.resolve(null)
      return this.core.oneAt(path, () => this.make(path, folder, text, mergeable))
    })
  }
  private async make(...asked: Parameters<Engine['makes']>): Promise<string | null> {
    const id = await this.makes(...asked)
    const placed = this.placed(asked[0])
    await (placed ? this.settle(placed.space) : this.core.commit())
    return id
  }
  private async makes(
    path: string,
    folder: boolean,
    text?: string,
    mergeable?: string,
    fits: (ready: Ready | null) => boolean = () => true,
  ): Promise<string | null> {
    const placed = this.placed(path)
    await placed?.space.rowStands(placed.path)
    if (!placed || placed.space.unjudged(placed.path)) return null
    if (placed.space.rootId === null) await this.takenUp(placed.space)
    const there = placed.space.heldAt(placed.path)
    if (there) {
      if (mergeable !== undefined) mergeableAfter(placed.space, there, mergeable)
      return null
    }
    if (folder && placed.space.folderAt(placed.path) !== undefined) return null
    const awaited = folder ? null : placed.space.awaitedAt(placed.path)
    if (awaited && (await claimed(this.core, placed.space, awaited, placed.path, text))) return null
    if (!folder && (await this.heldPaper(path))) return null
    const ready = await readied(this.core, placed.space, {
      path: placed.path,
      folder,
      ...(text === undefined ? {} : { text }),
      ...(mergeable === undefined ? {} : { mergeable }),
    })
    const at = await this.standing(path)
    if (at !== null && at !== path) return this.makes(at, folder, text, mergeable, fits)
    if (at === null) this.unheard.set(path, folder)
    return fits(ready) && ready && at !== null && !placed.space.heldAt(placed.path)
      ? makes(this.core, placed.space, ready)
      : null
  }
  private followed(path: string): { places: string[]; moves: number } {
    const places = [path]
    let moves = 0
    for (const { from, to } of this.core.went) {
      const rests = places.flatMap((one) => within(from, one, this.core.world.foldsCase) ?? [])
      moves += rests.length
      for (const rest of rests) {
        const at = rest ? this.core.world.join(to, rest) : to
        if (!places.includes(at)) places.push(at)
      }
    }
    return { places, moves }
  }
  private async standing(path: string): Promise<string | null> {
    const changing = (one: string) => {
      const placed = this.placed(one)
      return placed?.space.changing(placed.path)
    }
    for (;;) {
      const { places, moves } = this.followed(path)
      let found: string | null = null
      for (const one of places) {
        for (let ends = changing(one); ends; ends = changing(one)) await ends
        if (one !== path && this.heldAt(one)) continue
        if (!(await this.placed(one)?.space.disk.lies(one))) continue
        found = one
        break
      }
      const looked = found === null ? places : [found]
      if (moves === this.followed(path).moves && !looked.some((one) => changing(one) !== undefined)) return found
    }
  }
  moved(from: string, to: string): Promise<void> {
    return this.at(from, async () => {
      await this.core.ended(this.placed(to)?.space)
      await this.move(from, to)
    })
  }
  private async move(from: string, to: string): Promise<void> {
    const was = this.placed(from)
    const now = this.placed(to)
    if (!was || !now) return
    if (now.space.rootId === null) await this.takenUp(now.space)
    if (await this.heldPaper(to)) {
      await this.remove(this.entryAt(from)?.id, 'person')
      return
    }
    if (was.space !== now.space) {
      if (!(await this.carryAway(was, now))) {
        const kind = was.space.knownAt(was.path)?.kind === 'folder' ? 'folder' : 'file'
        await was.space.changes(`:${was.path}`, { t: 'make', to: was.path }, (disk) => disk.move(to, from, kind))
        return
      }
      const inside = atOrUnder(was.space, was.path)
        .map(({ kind, local_path }) => ({ kind, at: rerooted(local_path, was.path, now.path) }))
        .sort((a, b) => a.at.split('/').length - b.at.split('/').length)
      this.core.went.push({ from, to })
      this.core.world.carries?.(from, to)
      await this.remove(this.entryAt(from)?.id, 'person')
      if (!inside.length && !this.leavesOut(to)) {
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
        const path = this.core.world.join(now.space.row.root, one.at)
        if (one.kind === 'folder') await this.make(path, true)
        else if (!holdsDocument(one.kind)) await this.make(path, false)
        else {
          const kept = await wordsToKeep(now.space.disk, path)
          if (kept) await this.make(path, false, kept.text)
        }
      }
      return
    }
    const entry = was.space.knownAt(was.path)
    if (entry && !entry.local_path && (await now.space.disk.lies(to))) {
      this.unheard.set(to, false)
      return
    }
    const here = !entry || (await was.space.disk.here())
    if (here) moved(this.core, was.space, was.path, now.path)
    else intended(this.core, was.space, entry, goalAt(this.core, was.space, entry, now.path))
    await this.settle(was.space)
  }
  follows(space: SpaceState, goers: readonly Goer[]): Promise<{ over: string[]; steps: Goer[] }> {
    return this.core.use(async () => {
      const free = (at: string) => !space.unjudged(at) && !this.ownWork(space.full(at))
      const still = goers.every(({ entry: { local_path, deleted }, from }) => local_path === from && !deleted)
      if (!still || !goers.every(({ from, to }) => free(from) && free(to))) throw new ChangedSince(space.row.root)
      const going = new Set(goers.map(({ entry }) => entry))
      const over = goers.map(({ to }) => to).filter((at) => space.allHeldAt(at).some((one) => !going.has(one)))
      for (const one of over.flatMap((at) => space.knownAt(at) ?? [])) removed(this.core, space, one, 'person')
      const names = new Map(goers.map(({ entry, from, to }) => [to, keptName(space, entry, from, to)]))
      const steps = inOrder(space, goers)
      for (const { entry, to } of goers) space.put(entry, { local_path: to })
      for (const { entry, to } of steps)
        intended(this.core, space, entry, goalAt(this.core, space, entry, to, names.get(to) ?? nameOf(to)))
      await this.settle(space)
      await this.held.refresh()
      return { over, steps }
    }, space)
  }
  renamed(from: string, to: string): Promise<boolean> {
    return this.at(from, async () => {
      const [was, now] = [this.placed(from), this.placed(to)]
      const entry = was?.space.knownAt(was.path)
      if (!was || !now || !entry) return false
      intended(this.core, was.space, entry, goalAt(this.core, was.space, entry, now.path))
      await this.settle(was.space)
      return entry.local_path === now.path
    })
  }
  async holding(
    where: () => string | null,
    run: (at: string, held: Held) => Promise<void>,
    hands?: readonly string[],
  ): Promise<void> {
    await this.core.ended(this.placed(where() ?? '')?.space)
    for (;;) {
      const path = where()
      if (path === null) return
      const placed = this.placed(path)
      if (!placed) return run(path, { row: null, named: () => path, stands: () => true })
      const { space, path: at } = placed
      const lands = space.landing(at)
      if (lands) {
        await lands
        continue
      }
      const row = space.knownAt(at)
      const folder = space.folderOver(at)
      const was = folder?.local_path ?? ''
      const named = () => {
        const now = folder?.local_path ?? ''
        return now && now !== was ? space.full(rerooted(at, was, now)) : path
      }
      const stood = () => (row ? this.placeOf(row.id) : named())
      const stands = () => space.key(this.placed(stood() ?? '')?.path ?? '') === space.key(at)
      const all = [...new Set([row ?? folder ?? [], row ? atOrUnder(space, at) : []].flat())]
      const letGo = this.claims(all, hands)
      try {
        await Promise.all(all.flatMap(({ id }) => space.settling.get(id) ?? []))
        const now = stood()
        if (now !== null) await run(now, { row, named, stands })
        return
      } finally {
        if (letGo())
          await this.core
            .use(() => this.settle(space), space)
            .catch((error: unknown) => failed('what sync had put off was not moved', error))
      }
    }
  }
  placeOf(id: string): string | null {
    const row = this.row(id)
    const at = row?.space.belongsAt(row.entry)
    return row && at ? row.space.full(at) : null
  }
  private claims(entries: readonly EntryRow[], paths?: readonly string[]): () => boolean {
    const { inHand, hands } = this.core
    let over: () => void = () => undefined
    const ends = new Promise<void>((resolve) => (over = resolve))
    for (const { id } of entries) inHand.set(id, (inHand.get(id) ?? 0) + 1)
    const named = paths?.map((one) => this.normed(one))
    if (named) hands.set(ends, named)
    return () => {
      for (const { id } of entries) {
        const left = (inHand.get(id) ?? 1) - 1
        if (left) inHand.set(id, left)
        else inHand.delete(id)
      }
      hands.delete(ends)
      over()
      return entries.some(({ id }) => !inHand.has(id))
    }
  }
  private async holdingAt(
    path: string,
    hands: readonly string[] | undefined,
    run: (held: Held) => Promise<unknown>,
    mayBeNew = false,
  ): Promise<void> {
    const acted = { yet: false }
    await this.holding(
      () => path,
      async (_, held) => {
        const placed = this.placed(path)
        const known = this.entryAt(path)
        const lies = !known?.local_path && placed && (await placed.space.disk.lies(path))
        const absent = !mayBeNew && placed && !lies && this.core.firsts.has(placed.space.id)
        if ((known ? lies : absent) || !held.stands() || placed?.space.unjudged(placed.path)) return
        acted.yet = true
        await run(held)
      },
      hands,
    )
    if (!acted.yet) throw new ChangedSince(path)
  }
  moving(from: string, to: string, run: () => Promise<void>): Promise<void> {
    const space = this.placed(from)?.space
    const leaves = space && space !== this.placed(to)?.space
    const moves = (was: Held, now: Held) => {
      const acts = () => {
        if ((was.row?.local_path !== '' && !was.stands()) || now.named() !== to) throw new ChangedSince(from)
        return run()
      }
      return leaves ? this.leaving(space, was, now, acts) : this.movingIn(was, now, acts)
    }
    return this.holdingAt(from, leaves ? [] : [from, to], (was) =>
      this.holdingAt(to, undefined, (now) => moves(was, now), true),
    )
  }
  private async movingIn(from: Held, to: Held, run: () => Promise<void>): Promise<void> {
    const entry = from.row
    const paper = await this.heldPaper(to.named())
    const [was, now] = [this.placed(from.named()), this.placed(to.named())]
    const whole = entry && this.core.firsts.has(was?.space.id ?? '')
    if (!was || !now || !whole || paper) {
      await run()
      if (!whole) await this.moved(from.named(), to.named())
      return
    }
    const { space } = was
    const shown = () => ({ ...space.shown().entries.get(entry.id) })
    const moves = space.noted(async (act) => {
      const before = shown()
      const goal = goalAt(this.core, space, entry, now.path)
      intended(this.core, space, entry, goal)
      try {
        await act(entry.id, { t: 'move', from: was.path, to: now.path }, run)
      } catch (error) {
        const left = shown()
        const parent = left.parent === goal.parent ? before.parent : left.parent
        const name = left.name === goal.name ? before.name : left.name
        if (parent !== undefined && name !== undefined) intended(this.core, space, entry, { parent, name })
        throw error
      }
      if (await space.disk.here()) carried(space, was.path, now.path)
    }, true)
    await moves.finally(() => this.core.commit())
  }
  private async leaving(space: SpaceState, from: Held, to: Held, run: () => Promise<void>): Promise<void> {
    const path = this.placed(from.named())?.path ?? ''
    await this.readBeforeGone(from.named())
    const here = await this.core.use(() => this.bring(space, awayUnder(space, path)), space)
    if (!here) throw new Error(`${path} is not all on this device, and the account could not be reached`)
    await run()
    if (this.placed(to.named())) this.core.went.push({ from: from.named(), to: to.named() })
  }
  private readBeforeGone(path: string): Promise<void> {
    return this.at(path, async () => {
      const placed = this.placed(path)
      if (!placed) return
      for (const one of atOrUnder(placed.space, placed.path))
        if (this.core.numbers.get(one.id)?.behind) await foldIn(this.core, placed.space, one)
      await this.core.commit()
    })
  }
  removing(path: string, run: () => Promise<unknown>): Promise<void> {
    return this.holdingAt(path, [path], async ({ row, named }) => {
      await this.readBeforeGone(path)
      const back = await run()
      const id = row?.id ?? this.entryAt(named())?.id
      await this.at(path, () => this.remove(id, 'person', typeof back === 'string' ? back : undefined))
    })
  }
  making(path: string, run: () => Promise<unknown>): Promise<void> {
    return this.holdingAt(path, [path], run, true)
  }
  private normed(path: string): string {
    return norm(this.placed(path)?.space.row.root ?? path, path)
  }
  ownWork(path: string): boolean {
    if (this.core.handOn(this.normed(path))) return true
    const placed = this.placed(path)
    if (!placed) return false
    const { space } = placed
    const wanted = space.paths()
    for (const entry of space.allHeldAt(placed.path)) {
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
    return this.at(path, () => this.remove(this.entryAt(path)?.id, 'person', back))
  }
  missing(path: string, by: Absent): Promise<void> {
    return this.at(path, () => this.remove(this.entryAt(path)?.id, by))
  }
  missed(
    space: SpaceState,
    known: readonly EntryRow[],
    unseen: readonly EntryRow[],
    unknown: readonly string[],
  ): Promise<void> {
    const file = (one: EntryRow) => one.kind !== 'folder'
    return this.core.use(async () => {
      const lost = await this.lostOf(space, unseen)
      if (!lost.size) return
      const held = [...space.entries.values()].filter((one) => one.local_path && !lost.has(one))
      const words = new Set(held.map((one) => one.written_hash))
      const nowhere = [...lost].filter((one) => file(one) && !(one.written_hash && words.has(one.written_hash)))
      const missed = missedBy(nowhere.length, known.filter(file).length, unknown)
      if (!missed) throw new Error(`${String(lost.size)} missing here may be in what could not be read`)
      if (tooMany(missed)) await this.comeBack(space, lost)
      const alone = new Alone()
      const outermostFirst = [...lost].sort((a, b) => a.local_path.length - b.local_path.length)
      for (const one of outermostFirst) {
        const path = space.full(one.local_path)
        await alone.judge([], async () => {
          const absent = one.local_path ? await space.disk.absent(path, missed) : null
          if (absent) await this.remove(one.id, absent)
        })
      }
      alone.end()
    }, space)
  }
  drive(space: SpaceState, path: string, drive: string | undefined, seen: ReadonlySet<string>): Promise<boolean> {
    return this.core.use(async () => {
      const now = drive === undefined ? undefined : rootIdOf(drive)
      const folder = space.heldAt(path)
      if (folder?.kind !== 'folder' || (!folder.written_hash && !now)) return true
      const files = space.inside(path).filter((one) => one.kind !== 'folder' && !hiddenPath(one.local_path))
      const unseen = files.filter((one) => !seen.has(space.key(one.local_path)))
      const full = space.full(path)
      const mark = judgeDrive(full, folder.written_hash, now, files.length, files.length - unseen.length)
      if (!mark) return false
      space.put(folder, { written_hash: now ?? null })
      await this.core.commit()
      if (!mark.absent) await this.comeBack(space, await this.lostOf(space, unseen))
      return true
    }, space)
  }
  async lostOf(space: SpaceState, unseen: readonly EntryRow[]): Promise<ReadonlySet<EntryRow>> {
    const lost = new Set<EntryRow>()
    const judged = ({ local_path: at, deleted }: EntryRow) =>
      !!at && !deleted && !space.unjudged(at) && !this.ownWork(space.full(at))
    const files = unseen.filter((one) => one.kind !== 'folder' && judged(one))
    const gone = await space.disk.goneOf(files.map((one) => one.local_path))
    for (const one of unseen) {
      if (!judged(one)) continue
      const path = space.full(one.local_path)
      if (!(one.kind === 'folder' ? await space.disk.gone(path) : gone.has(one.local_path))) continue
      if (!(await space.disk.evicted(path))) lost.add(one)
    }
    return lost
  }
  private async comeBack(space: SpaceState, lost: ReadonlySet<EntryRow>): Promise<void> {
    for (const one of lost) {
      if (one.kind === 'file' && one.seq === null) continue
      space.put(one, { local_path: '' })
      if (one.kind !== 'folder') space.returning.set(one.id, null)
    }
    await this.settle(space)
  }
  private tellReturned(space: SpaceState): void {
    const files = new Map<string, string | null>()
    for (const [id, hash] of space.returning) {
      if (!space.entries.get(id)?.local_path) continue
      space.returning.delete(id)
      files.set(id, space.row.role === 'read' ? null : hash)
    }
    if (files.size) this.emit('returned', { files, unchanged: (all) => this.unchanged(all) })
  }
  private unchanged(files: Returned['files']): Promise<string[]> {
    return this.core.use(async () => {
      const out: string[] = []
      for (const [id, hash] of files) {
        const { space, entry } = this.row(id) ?? {}
        if (!space?.isLive(id) || !entry?.local_path || this.core.isHeld(id)) continue
        if (!hash || entry.written_hash !== hash) continue
        const path = space.full(entry.local_path)
        const says = async (words: string) => (await this.core.world.digest(unixLines(words))) === hash
        const doc = await this.core.doc(id)
        const seen = doc && (await space.disk.look(path))
        const same = seen
          ? seen.kind === 'text' && (await says(seen.text)) && (await says(doc.says().text))
          : (await space.disk.hashOf(path)) === hash
        if (same) out.push(path)
      }
      return out
    })
  }
  rooted(space: SpaceState): Promise<boolean> {
    return this.core.use(async () => (await this.takenUp(space, true)) === true, space)
  }
  private onlyIn(space: SpaceState, files: readonly EntryRow[]): Set<string | null> {
    const others = [...this.core.spaces.values()].filter((one) => one !== space)
    const elsewhere = new Set(others.flatMap((one) => [...one.entries.values()].map((of) => of.written_hash)))
    return new Set(files.map((entry) => entry.written_hash).filter((hash) => !elsewhere.has(hash)))
  }
  private folderIs(space: SpaceState, gone: boolean): boolean {
    if (gone !== space.folderGone) {
      space.folderGone = gone
      this.emit('folder', { gone })
    }
    return !gone
  }
  private async takenUp(space: SpaceState, scanning = false): Promise<First> {
    const isUnknown = space.rootId === UNTOLD_ROOT || (space.rootId === null && !this.core.world.lazy)
    if (!(scanning && isUnknown) && (await space.disk.here())) return this.folderIs(space, false)
    if (!this.core.firsts.has(space.id)) {
      this.folderIs(space, await space.disk.missing())
      return false
    }
    const { root } = space.row
    const full = (entry: EntryRow) => this.core.world.join(root, entry.local_path)
    const known = [...space.entries.values()].filter(
      (entry) => entry.local_path && !entry.deleted && !hiddenPath(entry.local_path),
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
      const holding = !listed || holdsDocuments(listed)
      const mark = await rootBy(
        (proof) => judgeRoot(space, now, files.length, found.size, holding, proof),
        () => proofIn(this.core, space, disk, this.onlyIn(space, files)),
      )
      const missing = new Set<EntryRow>()
      if (!isRoot(mark) || mark.absent) return { mark, missing, standing: [] }
      for (const entry of known) {
        if (found.has(entry) || this.ownWork(full(entry)) || !(await disk.gone(full(entry)))) continue
        missing.add(entry)
      }
      const paths = listed ?? [...found].map((entry) => entry.local_path)
      if (mark.replaced) return { mark, missing, standing: await standingIn(this.core, space, disk, paths, missing) }
      const loose = missing.size ? paths.filter((path) => !space.heldAt(path)) : []
      const seen = await standingIn(this.core, space, disk, loose, missing)
      return { mark, missing, standing: seen.filter(({ entry, same }) => same && missing.has(entry)) }
    })
    const mark = sayRoot(root, look?.seen.mark ?? 'unread')
    if (!look || !isRoot(mark)) {
      const isOther = mark === 'away' && look?.now !== UNTOLD_ROOT
      if (isOther || (await space.disk.missing())) this.folderIs(space, true)
      return mark === 'stranger' ? mark : false
    }
    this.folderIs(space, false)
    const { missing, standing } = look.seen
    if (mark.absent) return true
    for (const entry of missing) space.put(entry, { local_path: '' })
    for (const { entry, path } of mark.replaced ? [] : standing)
      intended(this.core, space, entry, goalAt(this.core, space, entry, path, nameOf(path)))
    if (space.rootId === null) for (const entry of files) space.put(entry, { mtime: null })
    const here = mark.replaced ? files.filter((entry) => !missing.has(entry)) : []
    for (const entry of here) space.put(entry, { written_hash: UNPROVEN })
    await arrived(this.core, space, standing)
    this.core.rootSeen(space, mark)
    await (standing.length ? this.settle(space) : this.core.commit())
    return true
  }
  restored(path: string, back: string): Promise<boolean> {
    return this.at(path, () => this.putBack(path, back))
  }
  private async putBack(path: string, back: string): Promise<boolean> {
    const placed = this.placed(path)
    if (!placed) return false
    if (await restored(this.core, placed.space, back, placed.path)) {
      await this.settle(placed.space)
      return true
    }
    const at = await this.standing(path)
    if (at !== null && at !== path) return this.putBack(at, back)
    await this.core.commit()
    return false
  }
  private async remove(id: string | undefined, by: 'person' | Absent, back?: string): Promise<void> {
    const row = this.row(id ?? '')
    const at = row?.space.belongsAt(row.entry)
    if (!row || !at || row.space.unjudged(at) || (await row.space.disk.evicted(row.space.full(at)))) return
    await hashWritten(this.core, row.space, atOrUnder(row.space, at))
    removed(this.core, row.space, row.entry, by, back)
    await this.settle(row.space)
    await this.held.refresh()
  }
  private async settle(space: SpaceState) {
    await this.core.commit()
    const { firsts, inHand } = this.core
    const acting = [...inHand.keys()].some((id) => space.entries.has(id))
    if (firsts.has(space.id) && !acting) await settleDisk(this.core, space, !isLocal(space.id))
  }
  private row(id: string): { space: SpaceState; entry: EntryRow } | null {
    const space = this.core.spaceOf(id)
    const entry = space?.entries.get(id)
    return space && entry ? { space, entry } : null
  }
  foldWritten(id: string): Promise<void> {
    return this.of(id, async () => {
      const row = this.row(id)
      if (row) await foldIn(this.core, row.space, row.entry)
      await this.core.commit()
    })
  }
  landing(id: string, disk: string | null, words: string | null): Promise<Landing> {
    return this.of(id, async () => {
      const row = this.row(id)
      return row ? landing(this.core, row.space, row.entry, disk, words) : 'unread'
    })
  }
  keepLost(id: string, lost: { local: boolean; remote: boolean }, local: string, remote: string): Promise<void> {
    return this.of(id, async () => {
      const space = this.core.spaceOf(id)
      if (!space) return
      keepLosers(this.core, space, id, lost, local, remote)
      await this.core.commit()
    })
  }
  async typedSince(doc: Doc, answer: Answer, base: string, words: string): Promise<void> {
    const space = this.core.spaceOf(doc.id)
    if (space) typedSince(this.core, space, doc, answer, base, words)
    await this.core.commit()
  }
  saves(id: string): void {
    const holding = this.core.held.get(id)
    if (holding) holding.saved = true
  }
  written(doc: Doc): Promise<void> {
    return this.of(doc.id, async () => {
      const row = this.row(doc.id)
      doc.flush()
      await this.core.commit()
      if (row && !this.core.isHeld(doc.id)) await project(this.core, row.space, row.entry, doc)
      await this.core.commit()
    })
  }
  holdFile(doc: Doc, base: string, local: string): Promise<void> {
    this.core.hold(doc, { t: 'file', base, local }, null)
    return this.core.commit()
  }
  pause(): Promise<void> {
    return this.core.use(async () => {
      for (const doc of [...this.core.docs.values()]) {
        if (this.core.pinned.has(doc.id) || !doc.flush()) continue
        const row = this.row(doc.id)
        if (row) await project(this.core, row.space, row.entry, doc)
      }
      await this.core.commit()
    })
  }
  saved(path: string, now: Saved): Promise<void> {
    const placed = this.placed(path)
    const id = placed?.space.heldAt(placed.path)?.id
    if (placed && id !== undefined) {
      const was = placed.space.saved.get(id)
      placed.space.saved.set(id, was?.words === now.over ? { ...now, over: was.over } : now)
    }
    return this.foreign(path)
  }
  async foreign(path: string, folder = false, stamp?: Stamp, settles = true): Promise<void> {
    await this.hears(path, folder, false, stamp)
    if (settles) await this.settles(this.placed(path)?.space)
  }
  settles(space?: SpaceState): Promise<void> {
    return this.core.use(() => (space ? this.settle(space) : this.core.commit()), space)
  }
  private hears(path: string, folder: boolean, settled: boolean, stamp?: Stamp): Promise<void> {
    return this.at(path, async () => {
      while (!(await this.known(path, folder, settled, stamp)));
    }).catch((error: unknown) => {
      this.unheard.set(path, folder)
      throw error
    })
  }
  private async known(path: string, folder: boolean, settled: boolean, stamp?: Stamp): Promise<boolean> {
    if (this.core.hands.size) {
      await Promise.all(this.core.hands.keys())
      return false
    }
    const placed = this.placed(path)
    if (!placed) return true
    const { space } = placed
    const changing = space.changing(placed.path)
    if (changing) return changing.then(() => false)
    const entry = space.heldAt(placed.path)
    if (!entry) {
      const at = this.core.went.length ? await this.standing(path) : path
      if (at !== null && at !== path) return this.known(at, folder, settled, stamp)
      return this.core.oneAt(path, () => this.met(placed, path, folder, settled))
    }
    if (folder) return true
    if (stamp) this.core.stampWaiting.set(entry.id, { mtime: stamp.mtime, size: stamp.size, mark: stamp.mark ?? null })
    if (entry.kind === 'file') this.core.touched.add(entry.id)
    else await foldedOut(this.core, space, entry)
    return this.heldAt(path) === entry
  }
  private async met({ space, path }: Placed, full: string, folder: boolean, settled: boolean): Promise<boolean> {
    if (space.leavesOut(path) || (folder && space.emptied.has(path))) return true
    if (space.heldAt(path)) return false
    if (!this.core.firsts.has(space.id)) return true
    const awaited = space.wantedAt(path).flatMap((id) => space.entries.get(id) ?? [])
    const unread = awaited.some((one) => !one.local_path && Core.isDocument(one) && !this.core.hasDoc(one.id))
    if (space.unjudged(path) || (!space.knownAt(path) && (settled ? unread : awaited.length))) {
      this.unheard.set(full, folder)
      return true
    }
    const document = !folder && holdsDocument(kindOfName(path))
    if (!folder && (isPictureCopy(path) || (!document && !this.core.world.blobs))) return true
    const words = document ? await wordsToKeep(space.disk, full) : (await space.disk.lies(full)) && {}
    if (!words || (await goes(this.core, space, path))) return true
    const free = () => !this.core.hands.size && !space.changing(path) && !space.heldAt(path) && !space.unjudged(path)
    const held = { same: true }
    const id = await this.makes(full, folder, words.text, undefined, (ready) => {
      held.same = free()
      if (held.same && !ready) this.unheard.set(full, folder)
      return held.same
    })
    return id !== null || (held.same && free())
  }
  meet(id: string, update: Uint8Array, reads: boolean): Promise<'go' | 'hold'> {
    return this.of(id, async () => {
      const doc = this.core.docs.get(id)
      const space = this.core.spaceOf(id)
      if (!doc || !space || this.core.isHeld(id)) return 'hold'
      doc.flush()
      const entry = space.entries.get(id)
      if (reads && entry && doc.hasPending) {
        doc.took(update, doc.seq)
        await readOnly(this.core, space, entry, doc)
        await this.core.commit()
        return 'hold'
      }
      const by = this.core.by.get(id) ?? null
      const met = await rejoin(this.core, space, doc, update, doc.seq, this.core.world.now(), by)
      await this.core.commit()
      return met === 'held' ? 'hold' : 'go'
    })
  }
  acked(id: string, seq: number, sv: Uint8Array, gone?: Uint8Array): Promise<void> {
    return this.of(id, async () => {
      const doc = this.core.docs.get(id)
      if (!doc) return
      doc.flush()
      doc.acked(seq, sv, gone)
      await this.core.commit()
    })
  }
  joins(id: string): boolean {
    const row = this.row(id)
    if (!row?.entry.local_path || row.entry.written_hash === UNPROVEN) return false
    return this.core.hasDoc(id) && this.core.firsts.has(row.space.id)
  }
  hold(id: string): Promise<Doc | null> {
    return this.of(id, async () => {
      const doc = await this.core.doc(id)
      if (!doc) return null
      this.core.pinned.add(id)
      doc.open()
      const space = this.core.spaceOf(id)
      if (space) used(this.core, space, id)
      await this.foldWritten(id)
      return doc
    })
  }
  letGo(id: string): Promise<void> {
    return this.core.use(async () => {
      this.core.pinned.delete(id)
      this.core.docs.get(id)?.flush()
      await this.core.commit()
      const space = this.core.spaceOf(id)
      if (space && handing(space, id)) this.emit('due', { space: space.id })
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
    this.core.flush()
    await this.core.commit()
  }
  stop() {
    this.core.life += 1
    for (const doc of this.core.docs.values()) doc.close()
  }
}
function awayFrom({ space, path }: Placed): EntryRow[] | null {
  const entry = space.knownAt(path)
  if (entry && entry.kind !== 'folder') {
    if (entry.local_path) return []
    return away(space, entry) ? [entry] : null
  }
  const left = awayUnder(space, path)
  return entry || left.length ? left : null
}
function within(root: string, path: string, foldsCase: boolean): string | null {
  const [base, full] = [norm(root, root), norm(root, path)]
  const head = full.slice(0, base.length)
  const same = foldsCase ? head.toLowerCase() === base.toLowerCase() : head === base
  if (!same || !['', '/'].includes(full.charAt(base.length))) return null
  return full.slice(base.length + 1)
}
export function relative(root: string, path: string, foldsCase: boolean): string | null {
  const inside = within(root, path, foldsCase)
  return inside === '' ? null : inside
}
